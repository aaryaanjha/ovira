// Image storage in a public Supabase Storage bucket (created by supabase/setup.sql).
// Uses the Storage REST API with the service role key, which must stay server-side.

import { isPreview, liveEnv } from "./environment.mjs";

const env = name => liveEnv(name).replace(/^["']|["']$/g, "").trim();
const supabaseUrl = () => (env("SUPABASE_URL") || env("NEXT_PUBLIC_SUPABASE_URL")).replace(/\/+$/, "");
const serviceKey = () => env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY");
export const storageBucket = () => env("SUPABASE_STORAGE_BUCKET") || "ovira-media";

export function supabaseStorageConfigured() {
  return Boolean(supabaseUrl() && serviceKey());
}

// Legacy service_role keys are JWTs and go in both headers. The newer sb_secret_... keys are
// not JWTs: Supabase expects them in the apikey header only and authorises the request from it.
function headers(extra = {}) {
  const key = serviceKey();
  return key.startsWith("sb_") ? { apikey: key, ...extra } : { apikey: key, Authorization: "Bearer " + key, ...extra };
}

const objectPath = url => {
  const prefix = supabaseUrl() + "/storage/v1/object/public/" + encodeURIComponent(storageBucket()) + "/";
  return url.startsWith(prefix) ? decodeURIComponent(url.slice(prefix.length)) : "";
};

export async function uploadToSupabase(id, fileName, bytes, mimeType) {
  const name = id + "/" + fileName;
  const encoded = name.split("/").map(encodeURIComponent).join("/");
  const bucket = encodeURIComponent(storageBucket());
  const response = await fetch(supabaseUrl() + "/storage/v1/object/" + bucket + "/" + encoded, {
    method: "POST",
    headers: headers({ "Content-Type": mimeType, "Cache-Control": "31536000", "x-upsert": "false" }),
    body: bytes,
  });
  if (!response.ok) throw new Error("Supabase Storage upload failed (" + response.status + "). Check the bucket and service role key.");
  return supabaseUrl() + "/storage/v1/object/public/" + bucket + "/" + encoded;
}

export async function deleteFromSupabase(url) {
  const name = objectPath(url);
  if (!name) return;
  const response = await fetch(supabaseUrl() + "/storage/v1/object/" + encodeURIComponent(storageBucket()), {
    method: "DELETE",
    headers: headers({ "Content-Type": "application/json" }),
    body: JSON.stringify({ prefixes: [name] }),
  });
  if (!response.ok && response.status !== 404) throw new Error("Supabase Storage delete failed (" + response.status + ").");
}

export function isSupabaseStorageUrl(url) {
  return Boolean(supabaseUrl()) && Boolean(objectPath(url));
}

// ---- Private files (call and shift recordings) ----
//
// Recordings are the most sensitive data here, so they can live in their own Supabase project,
// fully apart from the leads and clients. Set RECORDINGS_SUPABASE_URL and
// RECORDINGS_SUPABASE_SERVICE_ROLE_KEY to point the audio at that separate project. When they are
// not set, the audio stays in a private bucket of the main project (the previous behaviour). Either
// way the bucket is private, browsers never get a link, and only the owner can stream a file.

const recordingsOwnKey = () => env("RECORDINGS_SUPABASE_SERVICE_ROLE_KEY") || env("RECORDINGS_SUPABASE_SECRET_KEY");
const recordingsUrl = () => (env("RECORDINGS_SUPABASE_URL") || supabaseUrl()).replace(/\/+$/, "");
const recordingsKey = () => recordingsOwnKey() || serviceKey();
// True only when the audio has its own project AND its own key, fully apart from the leads and clients.
// A recordings URL without its own key is a misconfiguration, not a separate store, so it stays false.
export const recordingsSeparated = () => Boolean(env("RECORDINGS_SUPABASE_URL") && recordingsOwnKey());
function recordingsHeaders(extra = {}) {
  const key = recordingsKey();
  return key.startsWith("sb_") ? { apikey: key, ...extra } : { apikey: key, Authorization: "Bearer " + key, ...extra };
}

const privateBucket = () => env("RECORDINGS_SUPABASE_BUCKET") || env("SUPABASE_RECORDINGS_BUCKET") || "ovira-recordings";
// Where the audio is stored, for the admin setup check and tests. Never includes the key.
export const recordingsTarget = () => ({ host: recordingsUrl().replace(/^https?:\/\//, ""), bucket: privateBucket(), separated: recordingsSeparated() });
const privateUrl = name => recordingsUrl() + "/storage/v1/object/" + encodeURIComponent(privateBucket()) + "/" + encodeURIComponent(name);
let privateBucketChecked = false;

// Creates the bucket on first use, and refuses to store anything if someone made it public.
async function ensurePrivateBucket() {
  if (privateBucketChecked) return;
  const address = recordingsUrl() + "/storage/v1/bucket";
  const found = await fetch(address + "/" + encodeURIComponent(privateBucket()), { headers: recordingsHeaders(), cache: "no-store" });
  if (found.ok) {
    if ((await found.json()).public) throw new Error("The recordings bucket is public. Make it private in Supabase > Storage.");
  } else {
    const made = await fetch(address, {
      method: "POST", headers: recordingsHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ id: privateBucket(), name: privateBucket(), public: false }),
    });
    if (!made.ok && made.status !== 409) throw new Error("The private recordings bucket could not be created (" + made.status + ").");
  }
  privateBucketChecked = true;
}

export async function uploadPrivateFile(name, bytes, mimeType) {
  await ensurePrivateBucket();
  const response = await fetch(privateUrl(name), {
    method: "POST", headers: recordingsHeaders({ "Content-Type": mimeType, "x-upsert": "true" }), body: bytes,
  });
  if (!response.ok) throw new Error("Private upload failed (" + response.status + ").");
}

export const readPrivateFile = name => fetch(privateUrl(name), { headers: recordingsHeaders(), cache: "no-store" });

export async function deletePrivateFile(name) {
  const response = await fetch(privateUrl(name), { method: "DELETE", headers: recordingsHeaders() });
  // Supabase answers 400 with "not_found" for a file that is already gone.
  if (!response.ok && !/not.?found/i.test(await response.text())) throw new Error("Private delete failed (" + response.status + ").");
}

// Used by the admin setup check: confirms the recordings bucket exists, is reachable, and is private.
export async function checkRecordingsStorage() {
  if (!supabaseStorageConfigured()) {
    return { ok: true, title: "Recordings use a local folder", fix: "", detail: "Set RECORDINGS_SUPABASE_URL and RECORDINGS_SUPABASE_SERVICE_ROLE_KEY to keep recordings in their own Supabase project." };
  }
  const where = recordingsSeparated() ? "a separate project" : "the main project";
  try {
    const response = await fetch(recordingsUrl() + "/storage/v1/bucket/" + encodeURIComponent(privateBucket()), { headers: recordingsHeaders(), cache: "no-store" });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, title: "Supabase rejected the recordings key", fix: "Set RECORDINGS_SUPABASE_SERVICE_ROLE_KEY to the secret (service_role) key of the recordings project.", detail: "HTTP " + response.status };
    }
    // A missing bucket is fine: it is created on the first recording.
    if (response.status === 404 || response.status === 400) {
      return { ok: true, title: "Recordings bucket is created on first use", fix: "", detail: "In " + where + ", bucket \"" + privateBucket() + "\"" };
    }
    if (!response.ok) return { ok: false, title: "Supabase Storage returned an error for recordings", fix: "Check the recordings project status.", detail: "HTTP " + response.status };
    if ((await response.json()).public) return { ok: false, title: "Recordings bucket is public", fix: "In Supabase > Storage, edit \"" + privateBucket() + "\" and turn Public bucket off.", detail: "" };
    return { ok: true, title: "Recordings storage ready", fix: "", detail: "Private bucket \"" + privateBucket() + "\" in " + where };
  } catch (error) {
    return { ok: false, title: "The recordings project cannot be reached", fix: "Check RECORDINGS_SUPABASE_URL.", detail: String(error?.cause?.code || error?.message || "").slice(0, 120) };
  }
}

// Used by the admin setup check: confirms the key works and the bucket exists and is public.
export async function checkStorage() {
  if (!supabaseStorageConfigured()) {
    if (isPreview()) return { ok: true, title: "Uploads are off in this test version", fix: "", detail: "Live images are not touched. Set PREVIEW_SUPABASE_URL and PREVIEW_SUPABASE_SERVICE_ROLE_KEY to test uploads." };
    return process.env.VERCEL === "1"
      ? { ok: false, title: "Image uploads are not configured", fix: "Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the secret key) in Vercel, then redeploy.", detail: "" }
      : { ok: true, title: "Local image folder", fix: "", detail: "" };
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl()) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(supabaseUrl())) {
    return { ok: false, title: "SUPABASE_URL looks wrong", fix: "Use the Project URL from Supabase > Project Settings > API, for example https://abcdefgh.supabase.co", detail: "" };
  }
  try {
    const response = await fetch(supabaseUrl() + "/storage/v1/bucket/" + encodeURIComponent(storageBucket()), { headers: headers(), cache: "no-store" });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, title: "Supabase rejected the secret key", fix: "Set SUPABASE_SERVICE_ROLE_KEY to the secret (service_role) key, not the publishable/anon key.", detail: "HTTP " + response.status };
    }
    if (response.status === 404 || response.status === 400) {
      return { ok: false, title: "Image bucket \"" + storageBucket() + "\" does not exist", fix: "Run supabase/setup.sql in the Supabase SQL Editor, or create a public bucket with this name under Storage.", detail: "HTTP " + response.status };
    }
    if (!response.ok) return { ok: false, title: "Supabase Storage returned an error", fix: "Check the Supabase project status.", detail: "HTTP " + response.status };
    const bucket = await response.json();
    if (!bucket.public) return { ok: false, title: "Image bucket is private", fix: "In Supabase > Storage, edit the bucket and turn on Public bucket.", detail: "" };
    return { ok: true, title: "Image storage ready", fix: "", detail: "Bucket " + storageBucket() };
  } catch (error) {
    return { ok: false, title: "Supabase Storage cannot be reached", fix: "Check SUPABASE_URL.", detail: String(error?.cause?.code || error?.message || "").slice(0, 120) };
  }
}
