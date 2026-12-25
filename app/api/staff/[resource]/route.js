// The staff phone app talks to this address only. It signs in with a Bearer token, not a cookie,
// so other websites cannot make requests in someone's name and no Origin check is needed.
import { LoginError, authConfigured, signOut } from "../../../../lib/auth.mjs";
import { appHandlers, appSignIn, appUser, deviceStatus } from "../../../../lib/staff-app.mjs";
import { maximumPiece } from "../../../../lib/recordings.mjs";
import { audit } from "../../../../lib/audit.mjs";
import { ForbiddenError } from "../../../../lib/validation.mjs";
import { body, clientIp, clientIpKnown, failure, json, limited, sharedLimited } from "../../../../lib/http.mjs";

export const dynamic = "force-dynamic";

async function handle(request, context) {
  const { resource } = await context.params;
  const method = request.method;
  const ip = clientIp(request);
  let user = null;
  try {
    if (!authConfigured()) return json({ error: "Staff sign-in has not been configured." }, 503);
    if (resource === "device" && method === "POST") {
      if (await sharedLimited(request, "staff-device", clientIpKnown() ? 60 : 600, 60000)) return json({ error: "Too many requests." }, 429);
      return json({ data: await deviceStatus(await body(request, 2000)) });
    }
    if (resource === "login" && method === "POST") {
      if (await sharedLimited(request, "staff-login", clientIpKnown() ? 40 : 60, 15 * 60000)) {
        return json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, 429);
      }
      return json({ data: await appSignIn(await body(request, 2000), { ip, userAgent: request.headers.get("user-agent") || "" }) });
    }
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") || "")?.[1] || "";
    const session = await appUser(token);
    if (!session) return json({ error: "Sign in again." }, 401);
    user = session.user;
    if (limited(request, "staff:" + user.id, 200, 60000)) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
    if (resource === "logout" && method === "POST") {
      await signOut(token);
      await audit(user, "logout", user.username, "staff app", ip);
      return json({ data: true });
    }
    const run = Object.hasOwn(appHandlers, resource) ? appHandlers[resource][method] : null;
    if (typeof run !== "function") return json({ error: "Not found." }, 404);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    if (appHandlers[resource].binary) {
      if (Number(request.headers.get("content-length")) > maximumPiece) return json({ error: "This recording is too large." }, 413);
      return json({ data: await run(session, { query, ip, bytes: Buffer.from(await request.arrayBuffer()) }) });
    }
    return json({ data: await run(session, { query, ip, data: method === "GET" ? {} : await body(request, resource === "history" ? 120000 : 32000) }) });
  } catch (error) {
    if (error instanceof LoginError) return json({ error: error.message, needsCode: error.needsCode }, 403);
    if (error instanceof ForbiddenError) {
      await audit(user, "denied", "staff app: " + resource, method, ip);
      return json({ error: "You are not allowed to do this." }, 403);
    }
    return failure(error, "This did not work. Check the internet and try again.");
  }
}

export function GET(request, context) { return handle(request, context); }
export function POST(request, context) { return handle(request, context); }
