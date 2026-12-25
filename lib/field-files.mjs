// "Ovira Files": documents the office shares with the care team (price lists, leaflets, forms). Kept in the
// database itself, so they never mix with recordings, and shown only inside Ovira Work.
import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

export const largestFile = 2 * 1024 * 1024;
const mostFiles = 50;
// What the first bytes of each accepted kind look like. The name's ending is not trusted.
const kinds = {
  "application/pdf": bytes => bytes.subarray(0, 4).toString() === "%PDF",
  "image/png": bytes => bytes.subarray(1, 4).toString() === "PNG",
  "image/jpeg": bytes => bytes[0] === 0xff && bytes[1] === 0xd8,
  "image/webp": bytes => bytes.subarray(8, 12).toString() === "WEBP",
};

export const listFiles = () => database().prepare("SELECT id, name, type, size, createdAt FROM staff_files ORDER BY createdAt DESC LIMIT 100").all();

export async function readFile(id) {
  const file = await database().prepare("SELECT name, type, data FROM staff_files WHERE id = ?").get(requiredText({ id }, "id", 36));
  if (!file) throw new InputError("This file was removed.");
  return file;
}

export async function addFile(user, data, ip = "") {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const name = requiredText(data, "name", 120), type = String(data.type || "");
  const encoded = typeof data.data === "string" ? data.data : "";
  const bytes = Buffer.from(encoded, "base64");
  if (!Object.hasOwn(kinds, type) || !bytes.length || !kinds[type](bytes)) throw new InputError("Choose a PDF, PNG, JPEG or WebP file.");
  if (bytes.length > largestFile) throw new InputError("The file is larger than 2 MB.");
  const count = await database().prepare("SELECT COUNT(*) AS count FROM staff_files").get();
  if (Number(count.count) >= mostFiles) throw new InputError("Remove an old file first.");
  await database().prepare("INSERT INTO staff_files (id, name, type, size, data, createdAt, createdBy) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(randomUUID(), name, type, bytes.length, bytes.toString("base64"), new Date().toISOString(), user.username);
  await audit(user, "file.add", name, "", ip);
  return listFiles();
}

export async function removeFile(user, data, ip = "") {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  await database().prepare("DELETE FROM staff_files WHERE id = ?").run(id);
  await audit(user, "file.remove", id, "", ip);
  return listFiles();
}
