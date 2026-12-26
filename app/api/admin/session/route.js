import { cookies } from "next/headers";
import { LoginError, authConfigured, currentUser, sessionLifetime, sessionName, signIn, signOut } from "../../../../lib/auth.mjs";
import { audit } from "../../../../lib/audit.mjs";
import { body, clientIp, clientIpKnown, failure, json, rejectOrigin, sharedLimited } from "../../../../lib/http.mjs";

const cookie = () => ({
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.VERCEL === "1" || (process.env.APP_ORIGIN || "").trim().startsWith("https://"),
  path: "/",
  priority: "high",
});

export async function GET() {
  const user = await currentUser((await cookies()).get(sessionName)?.value).catch(() => null);
  if (!user) return json({ error: "Sign in to continue." }, 401);
  return json({ data: user });
}

export async function POST(request) {
  if (rejectOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  if (!authConfigured()) return json({ error: "Staff sign-in has not been configured." }, 503);
  // Per visitor IP; accounts also lock after 8 failures in 15 minutes (counted in the database).
  if (await sharedLimited(request, "admin-login", clientIpKnown() ? 20 : 60, 15 * 60000)) return json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, 429);
  try {
    const data = await body(request, 2000);
    const token = await signIn(data, { ip: clientIp(request), userAgent: request.headers.get("user-agent") || "", space: data.space === true });
    // Care executives work in the Ovira Work dashboard; the sign-in page sends them there.
    const user = data.space === true ? await currentUser(token, { space: true }) : null;
    const response = json({ ok: true, app: Boolean(user?.permissions.includes("app.only")) });
    response.cookies.set(sessionName, token, { ...cookie(), maxAge: sessionLifetime });
    return response;
  } catch (error) {
    if (error instanceof LoginError) return json({ error: error.message, needsCode: error.needsCode }, 401);
    return failure(error, "Sign-in is temporarily unavailable.");
  }
}

export async function DELETE(request) {
  if (rejectOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const token = (await cookies()).get(sessionName)?.value;
  const user = await currentUser(token, { space: true }).catch(() => null);
  await signOut(token).catch(() => {});
  if (user) await audit(user, "logout", user.username, "", clientIp(request));
  const response = json({ ok: true });
  response.cookies.set(sessionName, "", { ...cookie(), maxAge: 0 });
  return response;
}
