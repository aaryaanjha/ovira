import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The Android app answers "Not allowed." for any resource missing from its list. The browser copy of
// the screens (app/work/bridge.js) has no such list, so only this check notices a missing name.
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const page = read("android/ovira-work/app/src/main/assets/app.html");
const list = read("android/ovira-work/app/src/main/java/com/ovirascience/work/MainActivity.java").match(/RESOURCES = .*?asList\((.*?)\)\);/)[1];
const allowed = new Set([...list.matchAll(/"([a-z-]+)"/g)].map(found => found[1]));

test("the Android app allows every resource its screens ask for", () => {
  const asked = [...page.matchAll(/\b(?:send\("(?:GET|POST)", |openList\(|act\()"([a-z-]+)[?"]/g)].map(found => found[1]);
  assert.ok(asked.length > 10, "the pattern no longer finds the requests");
  assert.deepEqual([...new Set(asked)].filter(name => !allowed.has(name)), []);
});
