import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { database, describeDatabaseError, hasPersistentDatabase, resetRemoteClient, withTimeout } from "./database.mjs";
import { defaultContact, postStatuses } from "./content.mjs";
import { myths, seedArticles } from "./seed.mjs";
import { retiredArticles, withSearchCopy } from "./seo-content.mjs";
import { libraryArticles as baseLibrary } from "./blog-library.mjs";
import { gapArticles } from "./blog-library-gaps.mjs";

// The guide library plus the guides written from the competitor research (Dec 2026).
const libraryArticles = [...baseLibrary, ...gapArticles];
import { can } from "./roles.mjs";
import { audit } from "./audit.mjs";
import { passwordMatches } from "./auth.mjs";
import { alertLater } from "./notify.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

export { InputError, ForbiddenError };
export { hasAppointmentStorage, newLead } from "./leads.mjs";

const now = () => new Date().toISOString();
const emailValid = text => !text || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
const phoneValid = text => /^\+?[\d ().-]+$/.test(text) && /^\d{10,15}$/.test(text.replace(/\D/g, ""));
const enabledValue = value => value === true || value === 1 || value === "true" || value === "on";
const asBool = value => Boolean(Number(value));
async function validImageReference(value) {
  if (!value) return true;
  const uploaded = value.match(/^\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i);
  if (uploaded) return Boolean(await database().prepare("SELECT 1 FROM media WHERE id=?").get(uploaded[1]));
  const asset = value.match(/^\/assets\/([a-zA-Z0-9._-]+)$/);
  return Boolean(asset && existsSync(path.join(process.cwd(), "public", "assets", asset[1])));
}
const safeSections = value => {
  try {
    const parsed = JSON.parse(value || "[]");
    if (!Array.isArray(parsed) || parsed.some(section => !Array.isArray(section) || section.length !== 2 ||
      section.some(item => typeof item !== "string"))) throw new Error();
    return parsed;
  } catch {
    throw new Error("Stored article content is invalid.");
  }
};
const slugify = value => value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

export const initialPosts = seedArticles.map(article => ({
  ...article, slug: article.id, status: "Published",
  publishedAt: new Date(article.date + " UTC").toISOString(),
  updatedAt: new Date(article.date + " UTC").toISOString(),
  author: "OVIRA", featuredImage: "", seoTitle: article.title, metaDescription: article.description,
}));

export { hasPersistentDatabase };

function decodePost(post) {
  return { ...post, sections: safeSections(post.sections) };
}

function decodeContact(row) {
  if (!row) return { ...defaultContact };
  return { ...row };
}

// Public pages must keep rendering when the database is missing or unreachable:
// fall back to the built-in content and log the cause (never the data) for the operator.
// Each read is capped at a few seconds, and after a failure the database is skipped for a short
// while so every visitor is not made to wait (and Supabase is not flooded with failing logins).
// The cap leaves room for a new function to connect first; cached pages never wait for it.
const publicReadTimeout = 6000;
const databaseRetryDelay = 5000;
let databaseDownUntil = 0;

// The last successful database result is preferred over the starter content, so a brief outage
// cannot put links to articles that are no longer published on cached pages or in the sitemap.
const lastPublicRead = new Map();

// Every row must hold the fields the page prints. A row that does not belongs to another query (a
// connection fault), so it is treated as a failed read instead of crashing the page or being cached.
const filled = (...keys) => row => keys.every(key => typeof row?.[key] === "string" && row[key].trim());

function checkRows(label, rows, valid) {
  if ([rows].flat().every(valid)) return;
  resetRemoteClient();
  throw new Error("Unexpected rows returned for " + label + ".");
}

// Pages built at the same moment share one read instead of queueing the same query several times.
const runningReads = new Map();

function publicRead(label, read, fallback, valid) {
  if (!runningReads.has(label)) {
    runningReads.set(label, readOnce(label, read, fallback, valid).finally(() => runningReads.delete(label)));
  }
  return runningReads.get(label);
}

async function readOnce(label, read, fallback, valid) {
  const stale = () => lastPublicRead.has(label) ? lastPublicRead.get(label) : fallback();
  if (!hasPersistentDatabase()) return fallback();
  if (Date.now() < databaseDownUntil) return stale();
  try {
    const result = await withTimeout(read(), publicReadTimeout, "Loading " + label);
    checkRows(label, result, valid);
    lastPublicRead.set(label, result);
    return result;
  } catch (error) {
    databaseDownUntil = Date.now() + databaseRetryDelay;
    console.error("Database unavailable while loading " + label + ": " + describeDatabaseError(error).detail);
    return stale();
  }
}

// Content status rules: data-entry staff may only save drafts or send work for review, and may
// not change something that is already live. Publishing and deleting need content.publish.
function contentStatus(user, status, current, statuses = postStatuses) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  if (!statuses.includes(status)) throw new InputError("Choose a valid status.");
  if (!can(user, "content.publish")) {
    if (!["Draft", "Needs Review"].includes(status)) throw new InputError("Save as Draft or Needs Review. A manager or the owner publishes it.");
    if (current && !["Draft", "Needs Review"].includes(current.status)) throw new InputError("Only a manager or the owner can change published or archived items.");
  }
}

function sameVersion(current, data, label) {
  if (current && current.updatedAt !== data.updatedAt) throw new InputError("Someone else changed this " + label + ". Refresh before editing.");
}

const position = data => Number.isInteger(Number(data.position)) ? Math.max(0, Math.min(10000, Number(data.position))) : 0;

// Published articles whose publish time has arrived. A future publish time schedules the article.
export async function publicArticles() {
  const articles = await publicRead("articles",
    async () => (await database().prepare("SELECT * FROM posts WHERE status = 'Published' ORDER BY publishedAt DESC").all()).map(decodePost),
    () => initialPosts
      .map(article => ({ ...article, sections: article.sections.map(section => [...section]) }))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    filled("id", "slug", "title"));
  const time = now();
  return withLibrary(articles).filter(article => !retiredArticles[article.slug || article.id] && (!article.publishedAt || article.publishedAt <= time))
    .map(withSearchCopy);
}

// True while the article list comes from the starter content because the database could not be read.
// An article that only exists in the database is then missing from the list but not deleted, so the
// page must not answer (and cache) "not found".
export function articlesIncomplete() {
  return hasPersistentDatabase() && !lastPublicRead.has("articles");
}

// The guide library (lib/blog-library.mjs) ships with the code. A database article at the same
// address wins, so staff can take over any guide in the admin panel. The few guides that upgrade a
// short starter article ("replaces") take over its address, unless staff saved that article after
// the guide was written.
function withLibrary(articles) {
  const bySlug = new Map(articles.map(article => [article.slug || article.id, article]));
  const replaced = new Set();
  const added = [];
  for (const guide of libraryArticles) {
    const current = bySlug.get(guide.slug);
    if (current) {
      const editedLater = String(current.updatedAt || "") > guide.updatedAt;
      if (!guide.replaces || editedLater) continue;
      replaced.add(current);
      // Keep the starter's first publish date so the URL's history stays accurate.
      added.push({ ...guide, id: current.id, publishedAt: current.publishedAt || guide.publishedAt });
      continue;
    }
    added.push(guide);
  }
  return [...articles.filter(article => !replaced.has(article)), ...added]
    .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")));
}

// The current address of an article whose address was changed, for permanent redirects.
export async function articleRedirect(slug) {
  if (!hasPersistentDatabase() || typeof slug !== "string" || slug.length > 80) return "";
  // A database error is passed on: the page then keeps its last good version instead of caching a 404.
  const row = await withTimeout(database().prepare(`SELECT posts.slug FROM slug_redirects JOIN posts ON posts.id = slug_redirects.postId
    WHERE slug_redirects.fromSlug = ? AND posts.status = 'Published'`).get(slug), publicReadTimeout, "Loading redirect");
  return row?.slug || "";
}

export async function adminPosts(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  // Staff see the same upgraded starter titles and text as visitors (see lib/seo-content.mjs), so
  // the first save in the admin panel stores them in the database. Search-only fields are dropped.
  return (await database().prepare("SELECT * FROM posts ORDER BY updatedAt DESC").all()).map(post => {
    const { keywords, relatedIds, ...upgraded } = withSearchCopy(decodePost(post));
    return upgraded;
  });
}

export async function savePost(user, data) {
  const title = requiredText(data, "title");
  const suppliedId = optionalText(data, "id", 36);
  const id = suppliedId || randomUUID();
  const category = requiredText(data, "category");
  const status = requiredText(data, "status", 20);
  const description = optionalText(data, "description");
  const intro = optionalText(data, "intro");
  const author = optionalText(data, "author") || "OVIRA";
  const featuredImage = optionalText(data, "featuredImage", 500);
  const seoTitle = optionalText(data, "seoTitle", 160);
  const metaDescription = optionalText(data, "metaDescription", 300);
  const publishAtInput = optionalText(data, "publishAt", 40);
  if (status === "Published" && !intro && !data.sections?.length) throw new InputError("Add article text before publishing.");
  if (!Array.isArray(data.sections) || data.sections.length > 20) throw new InputError("Include up to 20 blog sections.");
  const sections = data.sections.map(section => {
    if (!Array.isArray(section) || section.length !== 2) throw new InputError("A blog section is invalid.");
    return [requiredText({ heading: section[0] }, "heading"), requiredText({ body: section[1] }, "body")];
  });
  const slugInput = optionalText(data, "slug", 80);
  const slug = slugify(slugInput || title);
  if (!slug) throw new InputError("Enter a title that can form a URL slug.");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new InputError("Use lowercase letters, numbers, and hyphens in the URL slug.");
  if (retiredArticles[slug]) throw new InputError("That URL is reserved for a redirect. Choose a different slug.");
  const current = await database().prepare("SELECT * FROM posts WHERE id = ?").get(id);
  if (suppliedId && !current) throw new InputError("Blog not found.");
  contentStatus(user, status, current);
  sameVersion(current, data, "blog");
  if (await database().prepare("SELECT id FROM posts WHERE slug = ? AND id != ?").get(slug, id)) {
    throw new InputError("That URL slug is already in use.");
  }
  if (!await validImageReference(featuredImage)) throw new InputError("Choose an existing site image or upload a valid image.");
  const timestamp = now();
  let publishedAt = current?.publishedAt || "";
  if (publishAtInput) {
    const parsed = Date.parse(publishAtInput);
    if (Number.isNaN(parsed)) throw new InputError("Choose a valid publish date and time.");
    publishedAt = new Date(parsed).toISOString();
  } else if (status === "Published" && !publishedAt) publishedAt = timestamp;
  const post = {
    id, slug, status, title, category, description, intro, sections: JSON.stringify(sections), featuredImage, author,
    publishedAt, updatedAt: timestamp, seoTitle, metaDescription,
  };
  if (current) {
    await database().prepare(`UPDATE posts SET slug=?, status=?, title=?, category=?, description=?, intro=?, sections=?,
      featuredImage=?, author=?, publishedAt=?, updatedAt=?, seoTitle=?, metaDescription=? WHERE id=?`)
      .run(post.slug, post.status, post.title, post.category, post.description, post.intro, post.sections,
        post.featuredImage, post.author, post.publishedAt, post.updatedAt, post.seoTitle, post.metaDescription, post.id);
    // Keep the old address working when a live article's URL changes.
    if (current.slug !== slug && current.publishedAt) {
      await database().prepare("DELETE FROM slug_redirects WHERE fromSlug = ?").run(current.slug);
      await database().prepare("INSERT INTO slug_redirects (fromSlug, postId, createdAt) VALUES (?, ?, ?)").run(current.slug, id, timestamp);
    }
  } else {
    await database().prepare(`INSERT INTO posts (id, slug, status, title, category, description, intro, sections, featuredImage,
      author, publishedAt, updatedAt, seoTitle, metaDescription) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(post.id, post.slug, post.status, post.title, post.category, post.description, post.intro, post.sections,
        post.featuredImage, post.author, post.publishedAt, post.updatedAt, post.seoTitle, post.metaDescription);
  }
  await database().prepare("DELETE FROM slug_redirects WHERE fromSlug = ?").run(slug);
  await audit(user, current ? "blog.update" : "blog.create", slug, status);
  return { ...decodePost(post), previousSlug: current?.slug };
}

async function removeRow(user, table, id, label) {
  if (!can(user, "content.delete")) throw new ForbiddenError();
  const key = requiredText({ id }, "id", 36);
  const result = await database().prepare("DELETE FROM " + table + " WHERE id = ?").run(key);
  if (!result.changes) throw new InputError(label + " not found.");
  await audit(user, table + ".delete", key);
}

export const deletePost = (user, id) => removeRow(user, "posts", id, "Blog");

export async function publicMyths() {
  return publicRead("myths",
    () => database().prepare("SELECT * FROM myths WHERE status='Published' ORDER BY position, createdAt").all(),
    () => myths.map((item, index) => ({ ...item, id: "seed-myth-" + (index + 1) })),
    filled("id", "myth", "fact"));
}

export async function adminMyths(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  return database().prepare("SELECT * FROM myths ORDER BY position, createdAt").all();
}

export async function saveMyth(user, data) {
  const suppliedId = optionalText(data, "id", 36);
  const id = suppliedId || randomUUID();
  const myth = requiredText(data, "myth");
  const fact = requiredText(data, "fact");
  const more = optionalText(data, "more");
  const status = requiredText(data, "status", 20);
  const current = await database().prepare("SELECT * FROM myths WHERE id = ?").get(id);
  if (suppliedId && !current) throw new InputError("Myth not found.");
  contentStatus(user, status, current);
  sameVersion(current, data, "entry");
  const timestamp = now();
  if (current) await database().prepare("UPDATE myths SET myth=?, fact=?, more=?, status=?, position=?, updatedAt=? WHERE id=?")
    .run(myth, fact, more, status, position(data), timestamp, id);
  else await database().prepare(`INSERT INTO myths (id, myth, fact, more, status, position, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, myth, fact, more, status, position(data), timestamp, timestamp);
  await audit(user, current ? "myth.update" : "myth.create", id, status);
  return database().prepare("SELECT * FROM myths WHERE id=?").get(id);
}

export const deleteMyth = (user, id) => removeRow(user, "myths", id, "Myth");

export async function publicTestimonials() {
  return publicRead("testimonials",
    () => database().prepare("SELECT id, name, content, details, profileImage FROM testimonials WHERE status='Published' ORDER BY position, createdAt").all(),
    () => [],
    filled("id", "name", "content"));
}

export async function adminTestimonials(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  return database().prepare("SELECT * FROM testimonials ORDER BY position, createdAt").all();
}

export async function saveTestimonial(user, data) {
  const suppliedId = optionalText(data, "id", 36);
  const id = suppliedId || randomUUID();
  const name = requiredText(data, "name");
  const content = requiredText(data, "content");
  const details = optionalText(data, "details");
  const profileImage = optionalText(data, "profileImage", 500);
  const status = requiredText(data, "status", 20);
  const consentBy = optionalText(data, "consentBy", 120);
  const consentDate = optionalText(data, "consentDate", 10);
  if (consentDate && !/^\d{4}-\d{2}-\d{2}$/.test(consentDate)) throw new InputError("Choose a valid consent date.");
  if (status === "Published" && (!consentBy || !consentDate)) {
    throw new InputError("Record who gave permission and when before publishing a testimonial.");
  }
  if (!await validImageReference(profileImage)) throw new InputError("Choose an existing site image or upload a valid image.");
  const current = await database().prepare("SELECT * FROM testimonials WHERE id=?").get(id);
  if (suppliedId && !current) throw new InputError("Testimonial not found.");
  contentStatus(user, status, current);
  sameVersion(current, data, "testimonial");
  const timestamp = now();
  // Star ratings are no longer collected: the site must not show ratings that are not verified reviews.
  if (current) await database().prepare(`UPDATE testimonials SET name=?, content=?, details=?, profileImage=?, rating=NULL,
    status=?, position=?, consentBy=?, consentDate=?, updatedAt=? WHERE id=?`)
    .run(name, content, details, profileImage, status, position(data), consentBy, consentDate, timestamp, id);
  else await database().prepare(`INSERT INTO testimonials (id, name, content, details, profileImage, rating, status, position,
    consentBy, consentDate, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, content, details, profileImage, status, position(data), consentBy, consentDate, timestamp, timestamp);
  await audit(user, current ? "testimonial.update" : "testimonial.create", id, status);
  return database().prepare("SELECT * FROM testimonials WHERE id=?").get(id);
}

export const deleteTestimonial = (user, id) => removeRow(user, "testimonials", id, "Testimonial");

export async function adminSlides(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  return (await database().prepare("SELECT * FROM slides ORDER BY position, createdAt").all()).map(slide => ({
    ...slide, enabled: asBool(slide.enabled),
  }));
}

const defaultSlides = [
  { id: "consultation", image: "/assets/ivf-consultation.webp", alt: "Indian woman listening to her husband as they talk over tea at home", caption: "Care that begins by listening" },
  { id: "laboratory", image: "/assets/ivf-lab.webp", alt: "Scientist in a turban and white coat preparing samples in a laboratory", caption: "Science guided by care" },
  { id: "guidance", image: "/assets/ivf-guidance.webp", alt: "Indian couple in a kurta and saree walking together past flowering trees", caption: "Your journey, your next step" },
];

// The bundled hero photos were replaced in December 2026. Databases seeded before then still hold
// the descriptions of the old pictures, so those exact texts are swapped for the current ones.
// Descriptions written by staff in the admin are left alone.
const retiredSlideAlts = new Map([
  ["/assets/ivf-consultation.webp", "Fertility specialist listening to a couple during a consultation"],
  ["/assets/ivf-lab.webp", "Embryologist working carefully in a modern IVF laboratory"],
  ["/assets/ivf-guidance.webp", "Fertility specialist reviewing personalized care options with a patient"],
]);
const currentAlt = slide => retiredSlideAlts.get(slide.image) === slide.alt?.trim()
  ? defaultSlides.find(item => item.image === slide.image).alt : slide.alt?.trim();

export async function publicSlides() {
  return publicRead("slides",
    async () => (await database().prepare("SELECT id, image, alt, caption FROM slides WHERE enabled=1 ORDER BY position, createdAt").all())
      .map(slide => ({
        id: slide.id, image: slide.image,
        alt: currentAlt(slide) || slide.caption?.trim() || "Fertility care image",
        caption: slide.caption,
      })),
    () => defaultSlides.map(slide => ({ ...slide })),
    filled("id", "image"));
}

export async function saveSlide(user, data) {
  if (!can(user, "content.publish")) throw new ForbiddenError();
  const suppliedId = optionalText(data, "id", 36);
  const id = suppliedId || randomUUID();
  const image = requiredText(data, "image", 500);
  const alt = requiredText(data, "alt");
  const caption = requiredText(data, "caption");
  if (!await validImageReference(image)) throw new InputError("Choose an existing site image or upload a valid image.");
  const enabled = enabledValue(data.enabled) ? 1 : 0;
  const current = await database().prepare("SELECT id, updatedAt FROM slides WHERE id=?").get(id);
  if (suppliedId && !current) throw new InputError("Slide not found.");
  sameVersion(current, data, "slide");
  const timestamp = now();
  if (current) await database().prepare("UPDATE slides SET image=?, alt=?, caption=?, enabled=?, position=?, updatedAt=? WHERE id=?")
    .run(image, alt, caption, enabled, position(data), timestamp, id);
  else await database().prepare(`INSERT INTO slides (id, image, alt, caption, enabled, position, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, image, alt, caption, enabled, position(data), timestamp, timestamp);
  await audit(user, current ? "banner.update" : "banner.create", id);
  return database().prepare("SELECT * FROM slides WHERE id=?").get(id);
}

export const deleteSlide = (user, id) => removeRow(user, "slides", id, "Slide");

// Saves a new display order for myths, testimonials, banners or social links: ids top to bottom.
export async function reorder(user, data) {
  const tables = { myths: "myths", testimonials: "testimonials", banners: "slides", socials: "socials" };
  const table = tables[data.type];
  if (!table) throw new InputError("Choose what to reorder.");
  if (!can(user, "content.publish")) throw new ForbiddenError();
  if (!Array.isArray(data.ids) || data.ids.length > 500 || data.ids.some(id => typeof id !== "string" || id.length > 36)) {
    throw new InputError("The new order is invalid.");
  }
  const timestamp = now();
  await database().transaction(data.ids.map((id, index) => ({
    sql: "UPDATE " + table + " SET position = ?, updatedAt = ? WHERE id = ?", params: [index, timestamp, id],
  })));
  await audit(user, data.type + ".reorder", data.ids.length + " items");
  return true;
}

export async function publicContact() {
  return publicRead("contact details",
    async () => decodeContact(await database().prepare("SELECT * FROM contact WHERE id=1").get()),
    () => ({ ...defaultContact }),
    filled("companyName", "phone", "whatsapp", "email"));
}

export async function adminContact(user) {
  if (!can(user, "contact.edit")) throw new ForbiddenError();
  return decodeContact(await database().prepare("SELECT * FROM contact WHERE id=1").get());
}

// The public phone, WhatsApp and email decide where every new enquiry goes, so only the owner may
// change them, after typing their password again, and every change is logged and emailed.
export async function saveContact(user, data) {
  if (!can(user, "contact.edit")) throw new ForbiddenError();
  if (!await passwordMatches(user, data.password)) throw new InputError("Enter your password to change contact details.");
  const companyName = requiredText(data, "companyName");
  const address = requiredText(data, "address");
  const phone = requiredText(data, "phone", 40);
  const whatsapp = requiredText(data, "whatsapp", 40).replace(/[+\s-]/g, "");
  const email = requiredText(data, "email", 254);
  const mapsUrl = optionalText(data, "mapsUrl", 500);
  if (!phoneValid(phone)) throw new InputError("Enter a valid public phone number.");
  if (!/^[1-9]\d{9,14}$/.test(whatsapp)) throw new InputError("Enter a WhatsApp number with its country code.");
  if (!emailValid(email)) throw new InputError("Enter a valid email address.");
  if (mapsUrl && !/^https:\/\/(maps\.app\.goo\.gl|www\.google\.com\/maps|maps\.google\.com)\//i.test(mapsUrl)) {
    throw new InputError("Enter a valid Google Maps link.");
  }
  const current = await database().prepare("SELECT * FROM contact WHERE id=1").get();
  if ((current?.updatedAt || "") !== (data.updatedAt || "")) throw new InputError("Someone else changed the contact details. Refresh before editing.");
  await database().prepare(`UPDATE contact SET companyName=?, address=?, phone=?, whatsapp=?, email=?, mapsUrl=?, updatedAt=? WHERE id=1`)
    .run(companyName, address, phone, whatsapp, email, mapsUrl, now());
  const changed = ["companyName", "address", "phone", "whatsapp", "email", "mapsUrl"]
    .filter(key => String(current?.[key] ?? "") !== String({ companyName, address, phone, whatsapp, email, mapsUrl }[key]));
  await audit(user, "contact.update", changed.join(", "), changed.map(key => key + ": " + (current?.[key] ?? "") + " → " + { companyName, address, phone, whatsapp, email, mapsUrl }[key]).join("; "));
  if (changed.some(key => ["phone", "whatsapp", "email"].includes(key))) {
    alertLater("Public contact details changed", [
      user.username + " changed: " + changed.join(", ") + ".",
      "New phone: " + phone + ", WhatsApp: " + whatsapp + ", email: " + email + ".",
      "If you did not make this change, sign in and change it back now.",
    ]);
  }
  return adminContact(user);
}

export async function adminSocials(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  return (await database().prepare("SELECT * FROM socials ORDER BY position, platform").all()).map(social => ({
    ...social, enabled: asBool(social.enabled),
  }));
}

export async function publicSocials() {
  return publicRead("social links",
    () => database().prepare("SELECT platform, url FROM socials WHERE enabled=1 AND url LIKE 'https://%' ORDER BY position, platform").all(),
    () => [],
    filled("platform", "url"));
}

export async function saveSocial(user, data) {
  if (!can(user, "content.publish")) throw new ForbiddenError();
  const suppliedId = optionalText(data, "id", 36);
  const id = suppliedId || randomUUID();
  const platform = requiredText(data, "platform", 50);
  const url = optionalText(data, "url", 500);
  const enabled = enabledValue(data.enabled) ? 1 : 0;
  if (enabled && !url) throw new InputError("Add a link before enabling this platform.");
  if (url) {
    let parsed;
    try { parsed = new URL(url); } catch { throw new InputError("Enter a valid social link."); }
    if (parsed.protocol !== "https:") throw new InputError("Social links must use HTTPS.");
  }
  const current = await database().prepare("SELECT id, updatedAt FROM socials WHERE id=?").get(id);
  if (suppliedId && !current) throw new InputError("Social link not found.");
  sameVersion(current, data, "social link");
  const timestamp = now();
  if (current) await database().prepare("UPDATE socials SET platform=?, url=?, enabled=?, position=?, updatedAt=? WHERE id=?")
    .run(platform, url, enabled, position(data), timestamp, id);
  else await database().prepare("INSERT INTO socials (id, platform, url, enabled, position, updatedAt) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, platform, url, enabled, position(data), timestamp);
  await audit(user, current ? "social.update" : "social.create", platform);
  return database().prepare("SELECT * FROM socials WHERE id=?").get(id);
}

export const deleteSocial = (user, id) => removeRow(user, "socials", id, "Social link");

export async function adminMedia(user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  return database().prepare("SELECT * FROM media ORDER BY createdAt DESC").all();
}

export async function addMedia(data) {
  const id = optionalText(data, "id", 36) || randomUUID();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new InputError("Invalid image ID.");
  await database().prepare("INSERT INTO media (id, fileName, mimeType, size, createdAt, url) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, requiredText(data, "fileName", 160), requiredText(data, "mimeType", 40), Number(data.size), now(),
      optionalText(data, "url", 2000));
  return database().prepare("SELECT * FROM media WHERE id=?").get(id);
}

export async function findMedia(id) {
  return (await database().prepare("SELECT * FROM media WHERE id=?").get(id)) || null;
}

export async function deleteMedia(id) {
  const media = await findMedia(requiredText({ id }, "id", 36));
  if (!media) throw new InputError("Image not found.");
  const inUse = await database().prepare(`SELECT
    (SELECT COUNT(*) FROM posts WHERE featuredImage = ?) +
    (SELECT COUNT(*) FROM testimonials WHERE profileImage = ?) +
    (SELECT COUNT(*) FROM slides WHERE image = ?) AS count`).get("/media/" + id, "/media/" + id, "/media/" + id);
  if (inUse.count) throw new InputError("This image is in use. Replace it before deleting.");
  await database().prepare("DELETE FROM media WHERE id=?").run(id);
  return media;
}
