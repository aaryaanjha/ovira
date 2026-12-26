// Where the company phones are. Off until the owner switches it on, and each person agrees on their
// phone first, which then shows all the time that location is on. Only the owner sees a place, every
// look at someone's day is logged, and places are deleted after 30 days.
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { isOwner } from "./roles.mjs";
import { istDay, istDayStart } from "./content.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const day = 86400000;
export const locationDays = 30;

export async function locationSettings() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'location'").get();
  try { return { on: JSON.parse(row?.value || "{}").on === true }; } catch { return { on: false }; }
}

export async function saveLocationSettings(user, data) {
  if (!isOwner(user)) throw new ForbiddenError();
  const before = await locationSettings(), next = { on: data.on === true };
  if (next.on && !before.on && data.confirmed !== true) {
    throw new InputError("Confirm that staff signed their consent and that a lawyer has checked the location tracking first.");
  }
  const value = JSON.stringify(next);
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('location', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'location'").run(value);
  await audit(user, "settings.update", "location", next.on ? "on" : "off");
  return next;
}

const number = (value, limit) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

// From the phone's own code: the places since it last had internet.
export async function saveLocations({ user, device }, data) {
  if (device.appVersion === "web" || Number(device.released) || device.locationUserId !== user.id || !(await locationSettings()).on) throw new InputError("This phone has no agreement to share its location.");
  if (!Array.isArray(data.points) || data.points.length > 100) throw new InputError("These places cannot be saved.");
  let saved = 0;
  for (const point of data.points) {
    const time = Number(point?.at);
    if (!number(point?.lat, 90) || !number(point?.lng, 180) || !(time > Date.now() - 7 * day && time < Date.now() + 5 * 60000)) continue;
    const accuracy = number(point.accuracy, 100000) ? Math.round(Math.abs(point.accuracy)) : 0;
    // The phone repeats a place until it gets an answer.
    const { changes } = await database().prepare("INSERT OR IGNORE INTO staff_locations (id, userId, deviceId, at, lat, lng, accuracy) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(device.id + ":" + Math.round(time), user.id, device.id, new Date(time).toISOString(), point.lat, point.lng, accuracy);
    saved += Number(changes);
  }
  await deleteOldLocations();
  return { saved };
}

export async function deleteOldLocations() {
  await database().prepare("DELETE FROM staff_locations WHERE at < ?").run(new Date(Date.now() - locationDays * day).toISOString());
}

// Everyone's latest place, or one person's day.
export async function staffLocations(user, { userId = "", date = "" } = {}) {
  if (!isOwner(user)) throw new ForbiddenError();
  await deleteOldLocations();
  if (userId) {
    const person = await database().prepare("SELECT id, username FROM users WHERE id = ?").get(requiredText({ userId }, "userId", 36));
    if (!person) throw new InputError("Account not found.");
    const chosen = date || istDay(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chosen) || Number.isNaN(Date.parse(chosen))) throw new InputError("Choose a valid day.");
    const from = istDayStart(chosen), to = new Date(Date.parse(from) + day).toISOString();
    await audit(user, "location.view", person.username, chosen);
    return { date: chosen, points: await database().prepare("SELECT at, lat, lng, accuracy FROM staff_locations WHERE userId = ? AND at >= ? AND at < ? ORDER BY at DESC").all(person.id, from, to) };
  }
  const people = await database().prepare("SELECT id, name, username FROM users WHERE active = 1 AND role = 'care_executive' ORDER BY name, username").all();
  const agreed = new Set((await database().prepare("SELECT locationUserId FROM staff_devices WHERE status = 'approved' AND locationUserId <> ''").all()).map(row => row.locationUserId));
  const last = new Map((await database().prepare(`SELECT userId, at, lat, lng, accuracy FROM staff_locations
    WHERE at = (SELECT MAX(newer.at) FROM staff_locations AS newer WHERE newer.userId = staff_locations.userId)`).all()).map(({ userId: id, ...place }) => [id, place]));
  return { ...await locationSettings(), days: locationDays, asOf: now(),
    people: people.map(person => ({ id: person.id, name: person.name || person.username, agreed: agreed.has(person.id), last: last.get(person.id) || null })) };
}
