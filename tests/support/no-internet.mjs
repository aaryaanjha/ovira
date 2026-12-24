// Loaded into the test copy of the site before it starts: WhatsApp gets a stand-in and every other
// outside address is refused, so a test copy can never message a real person.
// OVIRA_TEST_WHATSAPP=1 lets WhatsApp through, for a try with Meta's own test number.
import net from "node:net";

const whatsapp = process.env.OVIRA_TEST_WHATSAPP === "1" ? ["graph.facebook.com"] : [];
const local = host => ["localhost", "127.0.0.1", "::1", ...whatsapp].includes(String(host || "localhost").replace(/^\[|\]$/g, ""));
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input?.url || input));
  if (!whatsapp.length && url.hostname === "graph.facebook.com") return Response.json({ messages: [{ id: "test-" + crypto.randomUUID() }] });
  if (local(url.hostname)) return realFetch(input, options);
  throw new Error("The test copy does not use the internet: " + url.hostname);
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof target === "object" ? target?.host : typeof args[1] === "string" ? args[1] : undefined;
  if (target?.path || local(host)) return connect.apply(this, args);
  queueMicrotask(() => this.destroy(Object.assign(new Error("The test copy does not use the internet."), { code: "ETESTCOPY" })));
  return this;
};
