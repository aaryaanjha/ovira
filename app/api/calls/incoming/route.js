// A patient calls an Ovira virtual number back. The provider's Connect applet asks this address
// whom to ring and expects only the phone number, as plain text.
import { incomingCallRoute } from "../../../../lib/telephony.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  try {
    const target = await incomingCallRoute(query.token || "", query);
    if (target === null) return new Response("forbidden", { status: 403 });
    return new Response(target, { status: 200, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Incoming call routing failed: " + error.message);
    return new Response("error", { status: 500 });
  }
}
