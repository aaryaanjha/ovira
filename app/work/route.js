// Ovira Work in the browser: the same screens as the company phone app, for any phone or tablet.
// The page is put together once, at build time, from the app's own page and bridge.js. It holds no
// client details; those come from /api/staff after sign-in, as names only.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-static";

const appPolicy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const webPolicy = appPolicy + "; connect-src 'self'; img-src 'self'; manifest-src 'self'; form-action 'none'; base-uri 'none'";
const head = `<meta name="robots" content="noindex">
<meta name="theme-color" content="#2c3e42">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Ovira Work">
<link rel="manifest" href="/work.webmanifest">
<link rel="icon" href="/admin-app/work-192.png">
<link rel="apple-touch-icon" href="/admin-app/work-192.png">
`;

function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error("app.html changed: expected once: " + from);
  return text.replace(from, () => to);
}

export async function GET() {
  const page = await readFile(path.join(process.cwd(), "android/ovira-work/app/src/main/assets/app.html"), "utf8");
  const bridge = await readFile(path.join(process.cwd(), "app/work/bridge.js"), "utf8");
  const html = swap(swap(swap(page, appPolicy, webPolicy), "</head>", head + "</head>"), "<body>\n<script>", "<body>\n<script>\n" + bridge + "</script>\n<script>");
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
