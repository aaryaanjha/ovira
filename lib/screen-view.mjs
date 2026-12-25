// The owner looking at the screen of a company device (android/ovira-work, ScreenShare.java).
//
// Allowed only when all of this is true, and checked again for every picture: the owner switched screen
// viewing on, the device is a fully locked company device (never a browser or a personal phone), its
// person accepted the current rules, and their shift is running. The device shows a red bar meanwhile.
// Only the latest picture is kept, and it is deleted when viewing stops.
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { recordingSettings } from "./recordings.mjs";
import { isOwner } from "./roles.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

// The device hears about a request with its next check, at most 30 seconds later.
const KEEP_ASKING = 60000, FRESH = 15000, LARGEST = 400 * 1024;

// Why this device cannot be viewed now, or "".
export async function viewProblem(device, policyVersion) {
  if (!(await recordingSettings()).screen) return "Screen viewing is switched off.";
  if (!device || device.status !== "approved" || device.appVersion === "web" || device.reportedLock !== "full") return "Only a locked company device can be viewed.";
  if (!device.userId || device.policyUserId !== device.userId || device.policyVersion !== policyVersion) return "The person has not accepted the current rules on this device.";
  const shift = await database().prepare("SELECT id FROM shifts WHERE userId = ? AND endedAt = '' LIMIT 1").get(device.userId);
  return shift ? "" : "The shift is off. Screens are never viewed outside a shift.";
}

const viewRow = id => database().prepare("SELECT * FROM screen_views WHERE deviceId = ?").get(id);
const asked = row => Boolean(row && row.until > new Date().toISOString());

export async function watching(device, policyVersion) {
  return asked(await viewRow(device.id)) && !(await viewProblem(device, policyVersion));
}

export async function receiveFrame(device, bytes, policyVersion) {
  if (!(await watching(device, policyVersion))) return { more: false };
  if (!bytes.length || bytes.length > LARGEST || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new InputError("This picture cannot be used.");
  await database().prepare("UPDATE screen_views SET image = ?, at = ? WHERE deviceId = ?").run(bytes.toString("base64"), new Date().toISOString(), device.id);
  return { more: true };
}

// The panel asks every few seconds while the owner has the view open.
export async function viewScreen(user, id, policyVersion, ip = "") {
  if (!isOwner(user)) throw new ForbiddenError();
  const device = await database().prepare("SELECT * FROM staff_devices WHERE id = ?").get(requiredText({ id }, "id", 36));
  const problem = await viewProblem(device, policyVersion);
  if (problem) {
    if (device) await stopViewing(user, device.id);
    return { image: "", problem };
  }
  const row = await viewRow(device.id), until = new Date(Date.now() + KEEP_ASKING).toISOString();
  if (!asked(row)) await audit(user, "screen.view", device.model || device.id, "started", ip);
  await database().prepare("INSERT OR IGNORE INTO screen_views (deviceId) VALUES (?)").run(device.id);
  await database().prepare("UPDATE screen_views SET until = ?, requestedBy = ?" + (asked(row) ? "" : ", image = '', at = ''") + " WHERE deviceId = ?").run(until, user.username, device.id);
  const fresh = asked(row) && row.at && Date.now() - Date.parse(row.at) < FRESH;
  return { image: fresh ? row.image : "", at: fresh ? row.at : "", problem: "" };
}

export async function stopViewing(user, id) {
  if (!isOwner(user)) throw new ForbiddenError();
  await database().prepare("DELETE FROM screen_views WHERE deviceId = ?").run(requiredText({ id }, "id", 36));
  return true;
}
