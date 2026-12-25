// What came with the locked company device: files the office shares, and the owner's view of a screen.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { all, change, panel, people, phone, query } from "./support/world.mjs";

const { owner, manager, backend, yash, ravi } = people;
const pdf = Buffer.from("%PDF-1.4 made up").toString("base64"), jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3]);

describe("shared files", () => {
  test("someone who manages staff adds a file and the care team reads it", async () => {
    const added = await panel(owner, "staff-files", "POST", { name: "Prices.pdf", type: "application/pdf", data: pdf });
    assert.equal(added.data.length, 1);
    const a = await phone().ready("yash", { shift: false });
    const listed = (await a.ask("files", {}, { method: "GET" })).data;
    assert.equal(listed[0].name, "Prices.pdf");
    const file = (await a.ask("file", {}, { method: "GET", search: "?id=" + listed[0].id })).data;
    assert.equal(file.data, pdf);
  });
  test("others cannot add or remove files", async () => {
    for (const user of [backend, yash]) assert.equal((await panel(user, "staff-files", "POST", { name: "x.pdf", type: "application/pdf", data: pdf })).refused, "ForbiddenError");
    const [{ id }] = await all("SELECT id FROM staff_files");
    assert.equal((await panel(yash, "staff-files", "DELETE", { id })).refused, "ForbiddenError");
  });
  test("only real PDFs and pictures, and not too large", async () => {
    const bad = [{ type: "text/html", data: Buffer.from("<script>").toString("base64") }, { type: "application/pdf", data: Buffer.from("<html>").toString("base64") },
      { type: "application/pdf", data: Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(2 * 1024 * 1024)]).toString("base64") }, { type: "image/png", data: "" }];
    for (const item of bad) assert.equal((await panel(owner, "staff-files", "POST", { name: "x", ...item })).refused, "InputError");
  });
  test("a removed file is gone for the phone too", async () => {
    const [{ id }] = await all("SELECT id FROM staff_files");
    await panel(owner, "staff-files", "DELETE", { id });
    const a = await phone().ready("yash", { shift: false });
    assert.equal((await a.ask("file", {}, { method: "GET", search: "?id=" + id })).status, 400);
  });
});

describe("viewing a screen", () => {
  const frame = device => device.ask("screen", {}, { bytes: jpeg });
  const view = (user, device) => panel(user, "screen", "GET", { id: device.id });
  const switchOn = () => panel(owner, "recordings", "PATCH", { calls: false, shift: false, screen: true, confirmed: true });

  test("off from the start, and switching it on needs the owner's confirmation", async () => {
    const a = await phone().ready("yash");
    assert.match((await view(owner, a)).data.problem, /switched off/);
    assert.equal((await frame(a)).data.more, false);
    assert.equal((await panel(owner, "recordings", "PATCH", { screen: true })).refused, "InputError");
    assert.equal((await panel(manager, "recordings", "PATCH", { screen: true, confirmed: true })).refused, "ForbiddenError");
  });
  test("a picture is taken only while the owner is looking, during a shift", async () => {
    await switchOn();
    const a = await phone().ready("yash");
    assert.equal((await a.sync()).data.watch, false);
    assert.equal((await frame(a)).data.more, false, "nobody asked");
    assert.equal((await view(owner, a)).data.image, "");
    assert.equal((await a.sync()).data.watch, true);
    assert.equal((await frame(a)).data.more, true);
    assert.equal((await view(owner, a)).data.image, jpeg.toString("base64"));
    assert.ok((await all("SELECT * FROM audit_log WHERE action = 'screen.view'")).length >= 1);
    await panel(owner, "screen", "DELETE", { id: a.id });
    assert.equal((await query("SELECT COUNT(*) AS count FROM screen_views")).count, 0, "the picture is deleted");
    assert.equal((await frame(a)).data.more, false);
  });
  test("never outside a shift", async () => {
    const a = await phone().ready("yash");
    await view(owner, a);
    await a.ask("shift", { on: false });
    assert.match((await view(owner, a)).data.problem, /shift is off/);
    assert.equal((await frame(a)).data.more, false);
    assert.equal((await a.sync()).data.watch, false);
  });
  test("never a browser, an unlocked device or one with old rules", async () => {
    const web = await phone({ web: true }).ready("ravi");
    assert.match((await view(owner, web)).data.problem, /locked company device/);
    const loose = await phone({ lock: "off" }).ready("ravi");
    assert.match((await view(owner, loose)).data.problem, /locked company device/);
    const a = await phone().ready("yash");
    await change("UPDATE staff_devices SET policyVersion = '3' WHERE id = ?", a.id);
    assert.match((await view(owner, a)).data.problem, /rules/);
  });
  test("only the owner", async () => {
    const a = await phone().ready("yash");
    for (const user of [manager, backend, yash, ravi]) assert.equal((await view(user, a)).refused, "ForbiddenError");
  });
  test("only a small JPEG is kept", async () => {
    const a = await phone().ready("yash");
    await view(owner, a);
    assert.equal((await a.ask("screen", {}, { bytes: Buffer.from("<svg>") })).status, 400);
    assert.equal((await a.ask("screen", {}, { bytes: Buffer.concat([jpeg, Buffer.alloc(500 * 1024)]) })).status, 400);
  });
});
