// The SMS provider (Exotel) reports whether a message was delivered. Secured by the secret token
// that the server puts in the address with every SMS.
import { smsWebhook } from "../../../../lib/client-messages.mjs";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (Number(request.headers.get("content-length")) > 100000) return new Response("too large", { status: 413 });
  try {
    const ok = await smsWebhook(token, Object.fromEntries(await request.formData()));
    return new Response(ok ? "ok" : "forbidden", { status: ok ? 200 : 403 });
  } catch (error) {
    console.error("SMS webhook failed: " + error.message);
    return new Response("error", { status: 500 });
  }
}
