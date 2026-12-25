import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { adsConfig, adsHosts } from "./lib/ads.mjs";
import { googleTagsConfig, googleTagsHosts } from "./lib/google-tags.mjs";
import { databaseRegion } from "./lib/environment.mjs";

// Shown in the Vercel build log. "regions" in vercel.json should be the Vercel region in the same city.
if (process.env.VERCEL === "1") console.log("Database region: " + (databaseRegion() || "unknown"));

const redirects = [
  // Look-alike domains the company also owns. Without this they serve a second copy of the whole site.
  {
    source: "/:path*", has: [{ type: "host", value: "(?:www\\.)?overascience\\.(?:com|net|in|org)" }],
    destination: "https://www.ovirascience.com/:path*", permanent: true,
  },
  { source: "/sitemap..xml", destination: "/sitemap.xml", permanent: true },
  { source: "/index.html", destination: "/", permanent: true },
  { source: "/article.html", destination: "/article", permanent: true },
  ...["myths", "privacy", "terms"].map(page => ({
    source: "/" + page + ".html", destination: "/" + page, permanent: true,
  })),
  // Keyword-friendly addresses (Dec 2026). Old links, bookmarks and search results keep working.
  { source: "/blogs.html", destination: "/ivf-blog", permanent: true },
  { source: "/blogs", destination: "/ivf-blog", permanent: true },
  { source: "/appointment.html", destination: "/contact", permanent: true },
  { source: "/appointment", destination: "/contact", permanent: true },
  { source: "/article/myth-multiple-pregnancy", destination: "/article/ivf-and-twins", permanent: true },
  // Merged into the step-by-step guide to stop three IVF articles competing for the same searches.
  { source: "/article/ivf-explained", destination: "/article/ivf-treatment-process", permanent: true },
  // The Google Ads "IVF in Greater Noida West" ad points here; send it to the local landing page.
  { source: "/ivf/greater-noida", destination: "/ivf-greater-noida-west", permanent: false },
  // Any other /ivf or /fertility address (ad URL variants, typed guesses) lands on the same page.
  { source: "/ivf/:path*", destination: "/ivf-greater-noida-west", permanent: false },
  // Google Ads display paths (ovirascience.com/Fertility/Guidance, /IVF/Contact) were also used as
  // final URLs and 404'd. Match any case.
  { source: "/fertility", destination: "/ivf-greater-noida-west", permanent: false },
  { source: "/fertility/:path*", destination: "/ivf-greater-noida-west", permanent: false },
  { source: "/ivf", destination: "/ivf-greater-noida-west", permanent: false },
  // Addresses people and old links commonly guess.
  { source: "/home", destination: "/", permanent: true },
  { source: "/about.html", destination: "/about", permanent: true },
  { source: "/contact.html", destination: "/contact", permanent: true },
  { source: "/blog.html", destination: "/ivf-blog", permanent: true },
  { source: "/blog", destination: "/ivf-blog", permanent: true },
  { source: "/blog/:slug", destination: "/article/:slug", permanent: true },
  // The Android admin app is published as a GitHub release by .github/workflows/android-app.yml.
  { source: "/downloads/ovira-admin.apk", destination: "https://github.com/aaryaanjha/ovira/releases/download/android-app/ovira-admin.apk", permanent: false },
];

const production = process.env.NODE_ENV === "production";

const nextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["postgres"],
  turbopack: { root: dirname(fileURLToPath(import.meta.url)) },
  async redirects() { return redirects; },
  async headers() {
    // Everything the site loads is first-party except admin-uploaded images, which redirect to
    // Supabase Storage. Next.js still needs inline scripts and styles, so those stay allowed.
    // Google's hosts are allowed only on public pages, and only for the Google tags switched on.
    const google = kind => [...new Set([
      ...(googleTagsConfig() ? googleTagsHosts[kind] : []), ...(adsConfig() ? adsHosts[kind] : []),
    ])].map(host => " " + host).join("");
    const policy = allowFrames => [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (allowFrames ? "" : google("script")) + (production ? "" : " 'unsafe-eval'"),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self'" + (allowFrames ? "" : google("connect")),
      "frame-src " + (allowFrames ? "'self'" : google("frame").trim() || "'none'"),
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      ...(production ? ["upgrade-insecure-requests"] : []),
    ].join("; ");
    const contentSecurityPolicy = policy(false);
    const noindex = { key: "X-Robots-Tag", value: "noindex, nofollow" };
    return [
      {
        // The analytics pages show the site's own pages in a frame for the click heatmap, so they get
        // their own policy below; everything else keeps frame-src 'none'.
        source: "/((?!analytics$|admin$|admin/|staff$|staff/).*)",
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }],
      },
      {
        source: "/(analytics|admin|staff|admin/.*|staff/.*)",
        headers: [{ key: "Content-Security-Policy", value: policy(true) }],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          // Preview deployments and standalone review copies (SITE_NOINDEX=1) duplicate the live
          // site; keep them out of search results.
          ...(process.env.VERCEL_ENV === "preview" || process.env.SITE_NOINDEX === "1" ? [noindex] : []),
        ],
      },
      { source: "/admin/:path*", headers: [noindex, { key: "Cache-Control", value: "no-store" }] },
      { source: "/admin", headers: [noindex, { key: "Cache-Control", value: "no-store" }] },
      { source: "/staff", headers: [noindex, { key: "Cache-Control", value: "no-store" }] },
      { source: "/staff/:path*", headers: [noindex, { key: "Cache-Control", value: "no-store" }] },
      { source: "/analytics", headers: [noindex, { key: "Cache-Control", value: "no-store" }] },
      { source: "/api/:path*", headers: [noindex] },
      // Ovira Work in the browser. Checked again on every visit, so fixes reach tablets at once.
      { source: "/work", headers: [noindex, { key: "Cache-Control", value: "no-cache" }] },
      { source: "/work.webmanifest", headers: [noindex] },
      // The admin app's service worker must be re-checked on every visit so fixes reach installed apps.
      { source: "/admin-sw.js", headers: [noindex, { key: "Cache-Control", value: "no-cache" }] },
      { source: "/admin.webmanifest", headers: [noindex] },
      { source: "/staff.webmanifest", headers: [noindex] },
      { source: "/admin-app/:path*", headers: [noindex] },
      { source: "/.well-known/assetlinks.json", headers: [{ key: "Content-Type", value: "application/json" }] },
    ];
  },
};

export default nextConfig;
