// Receives page views, clicks and other events from components/Tracker.jsx and stores them in the
// site's own database (lib/analytics.mjs). It never answers with data, so nothing can be read
// back through it, and it never breaks the page: any failure is swallowed.
import { NextResponse } from "next/server";
import { forgetVisitor, ingest, isBot, newVisitorId, validId, visitorCookie, visitorCookieLifetime } from "../../../lib/analytics.mjs";
import { sessionName } from "../../../lib/auth.mjs";
import { clientIp, limited } from "../../../lib/http.mjs";
import { InputError } from "../../../lib/validation.mjs";

const maximumBytes = 32000;

const cookieOptions = maxAge => ({
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.VERCEL === "1" || (process.env.APP_ORIGIN || "").trim().startsWith("https://"),
  path: "/",
  maxAge,
});

const empty = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

function crossSite(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const url = new URL(request.url);
  const allowed = [url.protocol + "//" + (request.headers.get("host") || url.host)];
  if (process.env.APP_ORIGIN) allowed.push(process.env.APP_ORIGIN.trim().replace(/\/+$/, ""));
  return !allowed.includes(origin);
}

const header = (request, name) => {
  const value = request.headers.get(name) || "";
  try { return decodeURIComponent(value); } catch { return value; }
};

export async function POST(request) {
  if (crossSite(request)) return new NextResponse(null, { status: 403 });
  if (limited(request, "track", 240, 60000)) return new NextResponse(null, { status: 429 });
  const userAgent = request.headers.get("user-agent") || "";
  // Signed-in staff and automated browsers are not counted as visitors.
  if (isBot(userAgent) || /^[A-Za-z0-9_-]{43}$/.test(request.cookies.get(sessionName)?.value || "")) return empty();
  if (Number(request.headers.get("content-length")) > maximumBytes) return new NextResponse(null, { status: 413 });

  let payload;
  try {
    const raw = await request.text();
    if (raw.length > maximumBytes) return new NextResponse(null, { status: 413 });
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return new NextResponse(null, { status: 400 });

  const existing = request.cookies.get(visitorCookie)?.value || "";
  const response = empty();
  const consentEvent = Array.isArray(payload.e) ? payload.e.find(event => event?.t === "consent") : null;

  // Visitor withdrew consent: delete what we hold about them and drop the cookie.
  if (payload.c !== 1 || consentEvent?.v === 0) {
    if (validId(existing)) {
      await forgetVisitor(existing).catch(error => console.error("Analytics opt-out failed: " + error.message));
      response.cookies.set(visitorCookie, "", cookieOptions(0));
    }
  }

  let visitorId = "";
  if (payload.c === 1 && consentEvent?.v !== 0) {
    visitorId = validId(existing) ? existing : newVisitorId();
    // Refresh the cookie so active visitors keep the same ID for a year from their last visit.
    response.cookies.set(visitorCookie, visitorId, cookieOptions(visitorCookieLifetime));
  }

  try {
    await ingest(payload, {
      visitorId,
      userAgent,
      ip: clientIp(request),
      host: request.headers.get("host") || "",
      // Location comes from the hosting platform's own lookup; no outside service is called.
      country: header(request, "x-vercel-ip-country"),
      region: header(request, "x-vercel-ip-country-region"),
      city: header(request, "x-vercel-ip-city"),
    });
  } catch (error) {
    if (!(error instanceof InputError)) console.error("Analytics could not be saved: " + error.message);
  }
  return response;
}
