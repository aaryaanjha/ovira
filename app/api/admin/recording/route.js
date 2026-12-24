// Plays a call or shift recording for someone allowed to hear it. Its storage address stays on the server.
import { currentUser, sessionName } from "../../../../lib/auth.mjs";
import { recordingFor } from "../../../../lib/telephony.mjs";
import { shiftAudioFile } from "../../../../lib/recordings.mjs";
import { clientIp, failure, json } from "../../../../lib/http.mjs";
import { ForbiddenError } from "../../../../lib/validation.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await currentUser(request.cookies.get(sessionName)?.value).catch(() => null);
  if (!user) return json({ error: "Your session has ended. Sign in again." }, 401);
  try {
    const query = new URL(request.url).searchParams;
    const response = query.has("shift") ? await shiftAudioFile(user, query.get("shift"), clientIp(request)) : await recordingFor(user, query.get("id") || "", clientIp(request));
    return new Response(response.body, { headers: {
      "Content-Type": response.headers.get("content-type") || "audio/mpeg", "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    if (error instanceof ForbiddenError) return json({ error: "Your role does not allow this." }, 403);
    return failure(error, "The recording could not be loaded.");
  }
}
