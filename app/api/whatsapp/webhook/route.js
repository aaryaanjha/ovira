// WhatsApp Business Platform (Cloud API) webhook: Meta checks the address once with GET, then
// delivers patient replies and read receipts with POST, signed with the app secret.
import { whatsappVerify, whatsappWebhook } from "../../../../lib/telephony.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const challenge = await whatsappVerify(Object.fromEntries(new URL(request.url).searchParams)).catch(() => null);
  return challenge === null ? new Response("forbidden", { status: 403 }) : new Response(challenge, { headers: { "Content-Type": "text/plain" } });
}

export async function POST(request) {
  if (Number(request.headers.get("content-length")) > 1_000_000) return new Response("too large", { status: 413 });
  const raw = Buffer.from(await request.arrayBuffer());
  try {
    const ok = await whatsappWebhook(raw, request.headers.get("x-hub-signature-256") || "");
    return new Response(ok ? "ok" : "forbidden", { status: ok ? 200 : 403 });
  } catch (error) {
    console.error("WhatsApp webhook failed: " + error.message);
    return new Response("error", { status: 500 });
  }
}
