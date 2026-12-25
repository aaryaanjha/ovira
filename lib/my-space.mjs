// A person's own page in the staff portal (/staff/name): profile, attendance, tasks, reminders and
// their own files. It holds no client data, so it is safe for every role. Each person sees their own
// page; the owner can open everyone's and give tasks from /admin, and has no page of their own.
// "admin" is never given as an address.
import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { dateTimeLabel, istDay, istInputToIso, defaultContact } from "./content.mjs";
import { decodeXmlText, officeParts } from "./docx.mjs";
import { isOwner, roleLabels } from "./roles.mjs";
import { publicContact } from "./store.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

export const fileKinds = {
  word: { label: "Word", ending: ".docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", part: "word/document.xml" },
  excel: { label: "Excel", ending: ".xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", part: "xl/workbook.xml" },
  powerpoint: { label: "PowerPoint", ending: ".pptx", type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", part: "ppt/presentation.xml" },
};
const pictures = [["image/png", [137, 80, 78, 71]], ["image/jpeg", [255, 216, 255]], ["image/webp", [82, 73, 70, 70]]];
const maximumBytes = 2 * 1024 * 1024, maximumFiles = 20, maximumOpenItems = 200;
const now = () => new Date().toISOString();

// ---- Addresses ----

const nameToSlug = text => String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

// The address is given once and then kept, so a saved link still works after a rename.
export async function slugFor(id) {
  const row = await database().prepare("SELECT id, username, name, role, slug FROM users WHERE id = ?").get(id);
  if (!row) return "";
  if (row.role === "owner") return "";
  if (row.slug) return row.slug;
  const base = nameToSlug(row.name) || nameToSlug(row.username.split("@")[0]) || "staff";
  let slug = base;
  for (let number = 2; slug === "admin" || await database().prepare("SELECT 1 AS taken FROM users WHERE slug = ?").get(slug); number++) slug = base + "-" + number;
  try {
    await database().prepare("UPDATE users SET slug = ? WHERE id = ? AND slug = ''").run(slug, row.id);
  } catch (error) {
    // Two people with the same name at the same moment: the database lets one have it, the other asks again.
    if (!await database().prepare("SELECT 1 AS taken FROM users WHERE slug = ?").get(slug)) throw error;
  }
  return (await database().prepare("SELECT slug FROM users WHERE id = ?").get(row.id)).slug || slugFor(id);
}

// Whose page is asked for. Only the owner may name somebody else.
async function target(user, slug) {
  if (!slug || slug === await slugFor(user.id)) return database().prepare("SELECT * FROM users WHERE id = ?").get(user.id);
  if (!isOwner(user)) throw new ForbiddenError();
  const person = await database().prepare("SELECT * FROM users WHERE slug = ? AND role <> 'owner'").get(String(slug));
  if (!person) throw new InputError("There is no page with that name.");
  return person;
}

// ---- What the page shows ----

async function attendance(person) {
  // Care executives start their shift in Ovira Work, so here it is only shown.
  const app = person.role === "care_executive";
  const rows = app
    ? await database().prepare("SELECT startedAt AS inAt, endedAt AS outAt FROM shifts WHERE userId = ? ORDER BY startedAt DESC LIMIT 60").all(person.id)
    : await database().prepare("SELECT inAt, outAt FROM check_ins WHERE userId = ? ORDER BY inAt DESC LIMIT 60").all(person.id);
  return {
    fromApp: app, checkedIn: rows.some(row => !row.outAt),
    days: rows.map(row => ({ day: istDay(row.inAt), in: dateTimeLabel(row.inAt), out: row.outAt ? dateTimeLabel(row.outAt) : "" })),
  };
}

export async function mySpace(user, slug = "") {
  const person = await target(user, slug), own = person.id === user.id;
  const items = await database().prepare("SELECT * FROM my_items WHERE userId = ? ORDER BY done, CASE WHEN due = '' THEN 1 ELSE 0 END, due, createdAt DESC LIMIT 500").all(person.id);
  const files = await database().prepare("SELECT id, kind, name, size, createdAt FROM my_files WHERE userId = ? ORDER BY createdAt DESC").all(person.id);
  const contact = { ...defaultContact, ...await publicContact().catch(() => ({})) };
  const people = [];
  if (isOwner(user) && own) { // The list the owner gives tasks from.
    for (const row of await database().prepare("SELECT id, name, username, role FROM users WHERE active = 1 AND role NOT IN ('owner', 'partner') ORDER BY name, username").all()) {
      people.push({ name: row.name || row.username, role: roleLabels[row.role], slug: await slugFor(row.id) });
    }
  }
  return {
    own, owner: isOwner(user), people,
    person: { name: person.name || person.username, username: person.username, role: roleLabels[person.role], slug: await slugFor(person.id),
      workPhone: person.workPhone || "", joined: dateTimeLabel(person.createdAt) },
    company: { name: "Ovira IVF & Fertility", address: contact.address, phone: contact.phone, email: contact.email },
    attendance: await attendance(person),
    today: istDay(Date.now()),
    items: items.map(item => ({ id: item.id, kind: item.kind, title: item.title, done: Boolean(Number(item.done)), by: item.createdBy,
      day: item.due ? istDay(item.due) : "", made: istDay(item.createdAt), when: item.due ? dateTimeLabel(item.due) : "", due: Boolean(item.due && item.due <= now()), mine: item.createdBy === user.username })),
    files,
  };
}

// ---- Files ----

// Reading is done by splitting, never by patterns that search ahead: a made-up file could keep those busy for minutes.
const blocks = (xml, tag) => xml.split("</" + tag + ">").slice(0, -1).map(piece => {
  for (let at = piece.lastIndexOf("<" + tag); at >= 0; at = at ? piece.lastIndexOf("<" + tag, at - 1) : -1) {
    if (" >\t\r\n".includes(piece[at + tag.length + 1])) return piece.slice(at);
  }
  return "";
});
const texts = (xml, tag) => blocks(xml, tag).map(block => decodeXmlText(block.slice(block.indexOf(">") + 1)));
const byNumber = (a, b) => a.localeCompare(b, "en", { numeric: true });
const maximumXmlRead = 8 * 1024 * 1024;

function preview(kind, bytes) {
  const file = officeParts(bytes);
  let read = 0;
  const part = name => {
    if (read >= maximumXmlRead) return "";
    const text = file.read(name);
    read += text.length;
    return text;
  };
  if (kind === "word") return { paragraphs: blocks(part("word/document.xml"), "w:p").map(paragraph => texts(paragraph, "w:t").join("")).filter(Boolean).slice(0, 500) };
  if (kind === "powerpoint") {
    const slides = file.names.filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort(byNumber);
    return { slides: slides.slice(0, 100).map(name => texts(part(name), "a:t").slice(0, 200)) };
  }
  // Excel: the first sheet. Words are kept in one shared list and cells point into it.
  const shared = blocks(part("xl/sharedStrings.xml"), "si").map(entry => texts(entry, "t").join(""));
  const sheet = part(file.names.filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort(byNumber)[0]);
  const rows = blocks(sheet, "row").slice(0, 200).map(line => {
    const row = [];
    // An empty cell is written as <c .../> and has no end of its own.
    for (const cell of line.split("<c ").slice(1)) {
      const attributes = cell.slice(0, cell.indexOf(">"));
      if (attributes.endsWith("/")) continue;
      const column = [...(/\br="([A-Z]{1,3})/.exec(" " + attributes)?.[1] || "")].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      if (column < 0 || column >= 30) continue;
      const value = texts(cell, "v")[0] ?? texts(cell, "t").join("");
      while (row.length < column) row.push("");
      row[column] = /\bt="s"/.test(attributes) ? shared[Number(value)] || "" : value;
    }
    return row;
  });
  return { rows };
}

export async function openMyFile(user, id) {
  const file = await database().prepare("SELECT * FROM my_files WHERE id = ?").get(String(id));
  if (!file || file.userId !== user.id && !isOwner(user)) throw new ForbiddenError();
  if (file.userId !== user.id) await audit(user, "myspace.file", file.name);
  let shown = {};
  if (file.kind !== "gallery") try { shown = preview(file.kind, Buffer.from(file.data, "base64")); } catch { shown = {}; }
  return { id: file.id, name: file.name, kind: file.kind, type: file.type, data: file.data, ...shown };
}

async function addFile(user, person, data) {
  const name = requiredText(data, "name", 120), kind = requiredText(data, "kind", 20);
  if (kind !== "gallery" && !Object.hasOwn(fileKinds, kind)) throw new InputError("Unknown kind of file.");
  const bytes = Buffer.from(typeof data.data === "string" ? data.data : "", "base64");
  if (!bytes.length || bytes.length > maximumBytes) throw new InputError("Files must be no larger than 2 MB.");
  let type = "";
  if (kind === "gallery") {
    type = pictures.find(([, start]) => start.every((byte, index) => bytes[index] === byte))?.[0] || "";
    if (!type) throw new InputError("Add a JPG, PNG or WebP picture.");
  } else {
    const wanted = fileKinds[kind];
    let right = false;
    try { right = name.toLowerCase().endsWith(wanted.ending) && officeParts(bytes).names.includes(wanted.part); } catch { right = false; }
    if (!right) throw new InputError("Add a " + wanted.label + " file (" + wanted.ending + ").");
    type = wanted.type;
  }
  const { count } = await database().prepare("SELECT COUNT(*) AS count FROM my_files WHERE userId = ?").get(person.id);
  if (Number(count) >= maximumFiles) throw new InputError("There are already " + maximumFiles + " files. Delete one first.");
  await database().prepare("INSERT INTO my_files (id, userId, kind, name, type, size, data, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(randomUUID(), person.id, kind, name, type, bytes.length, bytes.toString("base64"), now());
  await audit(user, "myspace.upload", name);
}

// ---- Changes ----

async function addItem(user, person, data) {
  const kind = data.kind === "reminder" ? "reminder" : "task";
  // A reminder is a person's own note to themselves; the owner gives others tasks.
  if (kind === "reminder" && person.id !== user.id) throw new ForbiddenError();
  const title = requiredText(data, "title", 200);
  const due = istInputToIso(String(data.due || ""));
  if (due === null || kind === "reminder" && !due) throw new InputError("Choose a valid date and time.");
  const { count } = await database().prepare("SELECT COUNT(*) AS count FROM my_items WHERE userId = ? AND done = 0").get(person.id);
  if (Number(count) >= maximumOpenItems) throw new InputError("Finish or delete some entries first.");
  await database().prepare("INSERT INTO my_items (id, userId, kind, title, due, createdAt, createdBy) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(randomUUID(), person.id, kind, title, due, now(), user.username);
  if (person.id !== user.id) await audit(user, "myspace.task", person.username, title);
}

export async function changeMySpace(user, data) {
  const person = await target(user, data.person);
  if (data.action === "add") await addItem(user, person, data);
  else if (data.action === "done" || data.action === "remove") {
    const item = await database().prepare("SELECT * FROM my_items WHERE id = ? AND userId = ?").get(String(data.id), person.id);
    if (!item) throw new InputError("This entry is no longer there.");
    if (data.action === "done") await database().prepare("UPDATE my_items SET done = ? WHERE id = ?").run(data.done ? 1 : 0, item.id);
    // A task somebody else gave can be ticked off but not thrown away.
    else if (item.createdBy === user.username || isOwner(user)) await database().prepare("DELETE FROM my_items WHERE id = ?").run(item.id);
    else throw new ForbiddenError();
  } else if (data.action === "check-in" || data.action === "check-out") {
    if (person.id !== user.id || person.role === "care_executive") throw new ForbiddenError();
    const open = await database().prepare("SELECT id FROM check_ins WHERE userId = ? AND outAt = ''").get(person.id);
    if (data.action === "check-in" && !open) await database().prepare("INSERT INTO check_ins (id, userId, inAt) VALUES (?, ?, ?)").run(randomUUID(), person.id, now());
    if (data.action === "check-out" && open) await database().prepare("UPDATE check_ins SET outAt = ? WHERE id = ?").run(now(), open.id);
  } else if (data.action === "upload") await addFile(user, person, data);
  else if (data.action === "delete-file") {
    const { changes } = await database().prepare("DELETE FROM my_files WHERE id = ? AND userId = ?").run(String(data.id), person.id);
    if (!changes) throw new InputError("This file is no longer there.");
    await audit(user, "myspace.delete", person.username);
  } else throw new InputError("Unknown action.");
  return mySpace(user, data.person);
}
