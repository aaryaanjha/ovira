// Plays a call recording for someone allowed to hear it. The provider's link stays on the server.
import { currentUser, sessionName } from "../../../../lib/auth.mjs";
import { recordingFor } from "../../../../lib/telephony.mjs";
import { clientIp, failure, json } from "../../../../lib/http.mjs";
import { ForbiddenError } from "../../../../lib/validation.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await currentUser(request.cookies.get(sessionName)?.value).catch(() => null);
  if (!user) return json({ error: "Your session has ended. Sign in again." }, 401);
  try {
    const response = await recordingFor(user, new URL(request.url).searchParams.get("id") || "", clientIp(request));
    return new Response(response.body, { headers: {
      "Content-Type": response.headers.get("content-type") || "audio/mpeg", "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    if (error instanceof ForbiddenError) return json({ error: "Your role does not allow this." }, 403);
    return failure(error, "The recording could not be loaded.");
  }
}
