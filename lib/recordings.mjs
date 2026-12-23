// Our own copies of call recordings, in a private storage bucket. Browsers and phones never get a
// link to them: the server checks who is asking and streams the file (see recordingFor).
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { deletePrivateFile, readPrivateFile, supabaseStorageConfigured, uploadPrivateFile } from "./storage.mjs";
import { ForbiddenError, InputError, requiredText } from "./validation.mjs";

const maximumBytes = 50 * 1024 * 1024;
const localFolder = () => path.join(process.cwd(), ".data", "recordings");
const canStore = () => supabaseStorageConfigured() || process.env.VERCEL !== "1";
const audioType = type => /^audio\/[\w.+-]+/i.exec(type || "")?.[0] || "audio/mpeg";

// Copies recordings that are still only with the calling provider, a few at a time.
export async function copyRecordings(limit = 3) {
  if (!canStore()) return 0;
  const calls = await database().prepare(`SELECT id, recordingUrl FROM calls WHERE recordingUrl <> '' AND recordingPath = ''
    AND recordingDeletedAt = '' ORDER BY startedAt DESC LIMIT ?`).all(limit);
  let copied = 0;
  for (const call of calls) {
    try {
      const { providerRecording } = await import("./telephony.mjs");
      const response = await providerRecording(call.recordingUrl);
      if (!response.ok) throw new Error("provider answered " + response.status);
      if (Number(response.headers.get("content-length")) > maximumBytes) throw new Error("file is too large");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > maximumBytes) throw new Error("file is empty or too large");
      const name = call.id + ".audio";
      if (supabaseStorageConfigured()) await uploadPrivateFile(name, bytes, audioType(response.headers.get("content-type")));
      else {
        await mkdir(localFolder(), { recursive: true });
        await writeFile(path.join(localFolder(), name), bytes);
      }
      // A recording the owner deleted while this ran must not come back.
      const saved = await database().prepare("UPDATE calls SET recordingPath = ? WHERE id = ? AND recordingDeletedAt = ''").run(name, call.id);
      if (!saved.changes) await removeStored(name);
      else copied++;
    } catch (error) {
      console.error("Recording copy for call " + call.id + " failed: " + error.message);
    }
  }
  return copied;
}

export async function storedRecording(name) {
  if (supabaseStorageConfigured()) return readPrivateFile(name);
  const bytes = await readFile(path.join(localFolder(), path.basename(name))).catch(() => null);
  return bytes ? new Response(bytes, { headers: { "content-type": "audio/mpeg" } }) : new Response(null, { status: 404 });
}

async function removeStored(name) {
  if (supabaseStorageConfigured()) return deletePrivateFile(name);
  await unlink(path.join(localFolder(), path.basename(name))).catch(error => { if (error.code !== "ENOENT") throw error; });
}

// Only the owner (or someone the owner gave the switch to) can delete a recording. Logged.
export async function deleteRecording(user, data, ip = "") {
  if (!can(user, "calls.recordingsDelete")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  const call = await database().prepare("SELECT leadId, recordingUrl, recordingPath FROM calls WHERE id = ?").get(id);
  if (!call || (!call.recordingUrl && !call.recordingPath)) throw new InputError("No recording for this call.");
  if (call.recordingPath) await removeStored(call.recordingPath);
  await database().prepare("UPDATE calls SET recordingUrl = '', recordingPath = '', recordingDeletedAt = ? WHERE id = ?")
    .run(new Date().toISOString(), id);
  await audit(user, "call.recording_delete", id, "", ip);
  return true;
}
