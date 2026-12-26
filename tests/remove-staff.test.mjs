// Removing a person: their access ends for good, the history keeps their name, and nothing is lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addClient, addPerson, all, change, panel, people, query, row } from "./support/world.mjs";
import { signIn } from "../lib/auth.mjs";

const { owner, manager } = people;
const remove = (user, id) => panel(user, "users", "POST", { action: "remove", id });
const account = id => query("SELECT * FROM users WHERE id = ?", id);

test("a person with open enquiries stays until those are moved", async () => {
  const person = await addPerson("leaving", "employee");
  const { id } = await addClient();
  await change("UPDATE leads SET assignedTo = ? WHERE id = ?", person.id, id);
  assert.match((await remove(owner, person.id)).message || "", /open enquiries/);
  assert.equal((await panel(owner, "leads-reassign", "POST", { from: person.id, to: manager.id })).refused, undefined);
  assert.equal((await row(id)).assignedTo, manager.id);
  assert.equal((await remove(owner, person.id)).refused, undefined);
});

test("removing ends access, leaves the lists, keeps the record and frees the username", async () => {
  const username = "gone-" + randomUUID().slice(0, 6);
  const created = (await panel(owner, "users", "POST", { username, name: "Gone Person", role: "backend", password: "Staff-password-1" })).data;
  await signIn({ username, password: "Staff-password-1" });
  assert.equal((await remove(owner, created.id)).refused, undefined);
  await assert.rejects(signIn({ username, password: "Staff-password-1" }), /Incorrect/);
  assert.equal((await all("SELECT id FROM sessions WHERE userId = ?", created.id)).length, 0);
  assert.ok(!(await panel(owner, "users")).data.some(item => item.id === created.id));
  const kept = await account(created.id);
  assert.equal(kept.name, "Gone Person (removed)");
  assert.equal(Number(kept.active), 0);
  for (const data of [{ id: created.id, active: true }]) assert.ok((await panel(owner, "users", "PATCH", data)).refused);
  assert.ok((await panel(owner, "users", "POST", { action: "reset-password", id: created.id, password: "Staff-password-2" })).refused);
  assert.ok((await remove(owner, created.id)).refused);
  assert.equal((await panel(owner, "users", "POST", { username, name: "New Person", role: "backend", password: "Staff-password-1" })).refused, undefined);
});

test("only someone who manages staff may remove, and never the owner", async () => {
  const person = await addPerson("kept", "employee");
  assert.equal((await remove(manager, person.id)).refused, "ForbiddenError");
  assert.ok((await remove(owner, owner.id)).refused);
  assert.equal(Number((await account(person.id)).active), 1);
});
