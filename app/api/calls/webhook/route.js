// The calling provider (Exotel) reports how a masked call ended. Secured by the secret token in the
// address the owner pastes into the provider; the lead's history gets the result automatically.
import { callWebhook } from "../../../../lib/telephony.mjs";

export const dynamic = "force-dynamic";

async function readPayload(request) {
  const type = request.headers.get("content-type") || "";
  if (Number(request.headers.get("content-length")) > 100000) return {};
  try {
    if (type.includes("application/json")) return await request.json();
    if (type.includes("form")) return Object.fromEntries(await request.formData());
  } catch {}
  return Object.fromEntries(new URL(request.url).searchParams);
}

export async function POST(request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  try {
    const ok = await callWebhook(token, await readPayload(request));
    return new Response(ok ? "ok" : "forbidden", { status: ok ? 200 : 403 });
  } catch (error) {
    console.error("Call webhook failed: " + error.message);
    return new Response("error", { status: 500 });
  }
}

export const GET = POST;
