// The sensitive audio can live in its own Supabase project, apart from the leads and clients.
// These tests check only the choice of project and bucket from the environment; no network.
import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkRecordingsStorage, recordingsSeparated, recordingsTarget } from "../lib/storage.mjs";

const keys = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "RECORDINGS_SUPABASE_URL",
  "RECORDINGS_SUPABASE_SERVICE_ROLE_KEY", "RECORDINGS_SUPABASE_SECRET_KEY", "RECORDINGS_SUPABASE_BUCKET", "SUPABASE_RECORDINGS_BUCKET", "VERCEL_ENV"];
const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
const set = values => { for (const key of keys) delete process.env[key]; Object.assign(process.env, values); };
afterEach(() => { for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } });

describe("recordings storage", () => {
  test("with no recordings project, audio stays with the main project", () => {
    set({ SUPABASE_URL: "https://main.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_main" });
    assert.equal(recordingsSeparated(), false);
    assert.deepEqual(recordingsTarget(), { host: "main.supabase.co", bucket: "ovira-recordings", separated: false });
  });

  test("a recordings project and key separate the audio from the leads", () => {
    set({ SUPABASE_URL: "https://main.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_main",
      RECORDINGS_SUPABASE_URL: "https://voice.supabase.co", RECORDINGS_SUPABASE_SERVICE_ROLE_KEY: "sb_secret_voice" });
    assert.equal(recordingsSeparated(), true);
    assert.equal(recordingsTarget().host, "voice.supabase.co");
    assert.equal(recordingsTarget().separated, true);
  });

  test("a recordings URL without its own key is not treated as separate", () => {
    set({ RECORDINGS_SUPABASE_URL: "https://voice.supabase.co" });
    assert.equal(recordingsSeparated(), false);
  });

  test("a recordings URL cannot borrow the main project's key to count as separate", () => {
    set({ SUPABASE_URL: "https://main.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_main", RECORDINGS_SUPABASE_URL: "https://voice.supabase.co" });
    assert.equal(recordingsSeparated(), false);
  });

  test("the bucket name can be set, and defaults otherwise", () => {
    set({ SUPABASE_URL: "https://main.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", RECORDINGS_SUPABASE_BUCKET: "voice-files" });
    assert.equal(recordingsTarget().bucket, "voice-files");
  });

  test("without Supabase at all, recordings use a local folder and the check passes", async () => {
    set({});
    const result = await checkRecordingsStorage();
    assert.equal(result.ok, true);
    assert.match(result.title, /local folder/i);
  });

  test("the target never carries the key", () => {
    set({ SUPABASE_URL: "https://main.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_should_not_leak" });
    assert.doesNotMatch(JSON.stringify(recordingsTarget()), /secret|sb_/i);
  });
});
