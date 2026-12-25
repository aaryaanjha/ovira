// Audio from the company phones: recorded client calls and, when the owner switched it on, the
// microphone during a shift. Files sit in a private storage bucket. Browsers never get a link to
// them: the server checks who is asking and streams the file.
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can, isOwner } from "./roles.mjs";
import { deletePrivateFile, readPrivateFile, supabaseStorageConfigured, uploadPrivateFile } from "./storage.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const localFolder = () => path.join(process.cwd(), ".data", "recordings");
// Vercel refuses requests over 4.5 MB, so the phone sends a long call in pieces.
export const maximumPiece = 4 * 1024 * 1024;
const maximumPieces = 40;
const idPattern = /^[0-9a-f-]{36}$/;

// ---- Settings ----

const blankSettings = { calls: false, shift: false, screen: false };

export async function recordingSettings() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'recording'").get();
  try { return { ...blankSettings, ...JSON.parse(row?.value || "{}") }; } catch { return { ...blankSettings }; }
}

// Recording people is the owner's decision alone, and starts only after they confirm the checks.
export async function saveRecordingSettings(user, data) {
  if (!isOwner(user)) throw new ForbiddenError();
  const before = await recordingSettings();
  const next = { calls: data.calls === true, shift: data.shift === true, screen: data.screen === true };
  if (((next.calls && !before.calls) || (next.shift && !before.shift) || (next.screen && !before.screen)) && data.confirmed !== true) {
    throw new InputError("Confirm that staff signed their consent and that a lawyer has checked the recording first.");
  }
  const value = JSON.stringify(next);
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('recording', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'recording'").run(value);
  await audit(user, "settings.update", "recording", "calls " + (next.calls ? "on" : "off") + ", shift microphone " + (next.shift ? "on" : "off") + ", screen viewing " + (next.screen ? "on" : "off"));
  return next;
}

// ---- Files ----

const pieceNames = stored => {
  const [name, count] = String(stored).split("#");
  return Number(count) > 1 ? Array.from({ length: Number(count) }, (_, index) => name + "." + index) : [count ? name + ".0" : name];
};

async function savePiece(name, bytes) {
  if (supabaseStorageConfigured()) return uploadPrivateFile(name, bytes, "audio/mp4");
  if (process.env.VERCEL === "1") throw new InputError("Recordings need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  await mkdir(localFolder(), { recursive: true });
  await writeFile(path.join(localFolder(), name), bytes);
}

async function readPiece(name) {
  if (supabaseStorageConfigured()) {
    const response = await readPrivateFile(name);
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  }
  return readFile(path.join(localFolder(), path.basename(name))).catch(() => null);
}

export async function storedRecording(stored) {
  const names = pieceNames(stored);
  const first = await readPiece(names[0]);
  if (!first) return new Response(null, { status: 404 });
  // One piece in memory at a time.
  let next = 0;
  const body = new ReadableStream({
    async pull(controller) {
      const bytes = next === 0 ? first : await readPiece(names[next]);
      if (!bytes) return controller.error(new Error("A piece of the recording is missing."));
      controller.enqueue(new Uint8Array(bytes));
      if (++next === names.length) controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "audio/mp4" } });
}

async function removeStored(stored) {
  for (const name of pieceNames(stored)) {
    if (supabaseStorageConfigured()) await deletePrivateFile(name);
    else await unlink(path.join(localFolder(), path.basename(name))).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}

// ---- From the phone ----

// Saves one piece. The phone repeats a piece until it gets an answer, so doing it twice is harmless.
// The original file name is never sent: a phone's own recorder may put the client's number in it.
export async function receiveAudio(user, query, bytes) {
  const settings = await recordingSettings();
  const kind = query.kind === "shift" ? "shift" : "call";
  const id = String(query.id || ""), part = Number(query.part || 0), parts = Number(query.parts || 1);
  if (!idPattern.test(id) || !Number.isInteger(part) || !Number.isInteger(parts) || parts < 1 || parts > maximumPieces || part < 0 || part >= parts) {
    throw new InputError("This recording cannot be saved.");
  }
  if (!bytes.length || bytes.length > maximumPiece) throw new InputError("This recording is empty or too large.");
  if (!settings[kind === "shift" ? "shift" : "calls"]) throw new InputError("Recording is switched off.");
  const stored = id + ".audio#" + parts;
  if (kind === "call") {
    const call = await database().prepare("SELECT recordingPath, recordingDeletedAt FROM calls WHERE id = ? AND userId = ?").get(id, user.id);
    if (!call || call.recordingDeletedAt) throw new InputError("Call not found.");
    if (call.recordingPath) return true;
    await savePiece(id + ".audio." + part, bytes);
    if (part === parts - 1) await database().prepare("UPDATE calls SET recordingPath = ? WHERE id = ? AND recordingDeletedAt = ''").run(stored, id);
    return true;
  }
  const started = new Date(Number(query.startedAt));
  if (Number.isNaN(started.getTime())) throw new InputError("This recording has no start time.");
  // It must fall inside one of this person's own shifts (a minute of slack for the phone's clock).
  const startedAt = started.toISOString();
  const shift = await database().prepare("SELECT id FROM shifts WHERE userId = ? AND startedAt <= ? AND (endedAt = '' OR endedAt >= ?) ORDER BY startedAt DESC LIMIT 1")
    .get(user.id, new Date(started.getTime() + 60000).toISOString(), startedAt);
  if (!shift) throw new InputError("This recording is outside a shift.");
  if (await database().prepare("SELECT 1 AS saved FROM shift_audio WHERE id = ?").get(id)) return true;
  await savePiece(id + ".audio." + part, bytes);
  if (part === parts - 1) {
    await database().prepare("INSERT OR IGNORE INTO shift_audio (id, shiftId, userId, startedAt, seconds, path) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, shift.id, user.id, startedAt, Math.max(0, Math.min(3600, Number.parseInt(query.seconds, 10) || 0)), stored);
  }
  return true;
}

// ---- In the panel ----

export async function shiftAudio(user, shiftId) {
  if (!isOwner(user)) throw new ForbiddenError();
  return database().prepare("SELECT id, startedAt, seconds FROM shift_audio WHERE shiftId = ? AND path <> '' ORDER BY startedAt").all(requiredText({ shiftId }, "shiftId", 36));
}

export async function shiftAudioFile(user, id, ip = "") {
  if (!isOwner(user)) throw new ForbiddenError();
  const row = await database().prepare("SELECT path FROM shift_audio WHERE id = ? AND path <> ''").get(requiredText({ id }, "id", 36));
  if (!row) throw new InputError("This recording was deleted.");
  const response = await storedRecording(row.path);
  if (!response.ok) throw new InputError("The recording could not be loaded.");
  await audit(user, "shift.recording", id, "", ip);
  return response;
}

// The person asked to be forgotten: their voice goes too. The calls themselves stay as times only.
export async function deleteLeadRecordings(leadId) {
  const calls = await database().prepare("SELECT id, recordingPath FROM calls WHERE leadId = ?").all(leadId);
  for (const call of calls) {
    if (call.recordingPath) await removeStored(call.recordingPath);
    // Marked as deleted either way, so a phone that was offline cannot send one afterwards.
    await database().prepare("UPDATE calls SET recordingUrl = '', recordingPath = '', recordingDeletedAt = ? WHERE id = ?").run(now(), call.id);
  }
}

// Only the owner (or, for calls, someone the owner gave the switch to) can delete a recording. Logged.
export async function deleteRecording(user, data, ip = "") {
  if (data.shiftId) {
    if (!isOwner(user)) throw new ForbiddenError();
    const rows = await database().prepare("SELECT id, path FROM shift_audio WHERE shiftId = ? AND path <> ''").all(requiredText(data, "shiftId", 36));
    for (const row of rows) {
      await removeStored(row.path);
      // The row stays, without its file, so the phone cannot send the same piece again.
      await database().prepare("UPDATE shift_audio SET path = '' WHERE id = ?").run(row.id);
    }
    await audit(user, "shift.recording_delete", String(data.shiftId), rows.length + " files", ip);
    return true;
  }
  if (!can(user, "calls.recordingsDelete")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  const call = await database().prepare("SELECT recordingPath FROM calls WHERE id = ?").get(id);
  if (!call?.recordingPath) throw new InputError("No recording for this call.");
  await removeStored(call.recordingPath);
  await database().prepare("UPDATE calls SET recordingUrl = '', recordingPath = '', recordingDeletedAt = ? WHERE id = ?").run(now(), id);
  await audit(user, "call.recording_delete", id, "", ip);
  return true;
}
