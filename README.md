# OVIRA

OVIRA is a Next.js fertility-care website with a protected admin panel at `/admin`. Public blogs, Myths & Facts, testimonials, homepage slides, contact information, and social links share the admin panel's content store.

## Where to change what

Each public page is one file. Shared pieces live in `components/`, data and rules in `lib/`.

| To change | Edit |
|---|---|
| Home page (hero, journey picker, myths preview, blog cards, about, FAQ, closing) | `app/(site)/page.jsx` |
| Myths & Facts page | `app/(site)/myths/page.jsx` |
| Blogs list page | `app/(site)/ivf-blog/page.jsx` (list, search and page numbers: `components/Journal.jsx`) |
| One article page | `app/(site)/article/[id]/page.jsx` (layout: `ArticleView` in `components/PublicContent.jsx`) |
| About, Contact, Privacy, Terms | `app/(site)/about`, `contact`, `privacy`, `terms` |
| Header, footer, phone contact bar | `components/SiteHeader.jsx`, `SiteFooter.jsx`, `MobileContactBar.jsx` |
| Hero photos | Admin → Banners & Media (code: `components/HeroBackdrop.jsx`) |
| IVF cycle diagram | `components/IVFCycle.jsx` |
| Home FAQ answers | `lib/faq.mjs` |
| Articles, myths, testimonials, contact details | Admin dashboard at `/admin` (starter text: `lib/seed.mjs`) |
| Page titles, descriptions, structured data helpers | the `metadata` at the top of each page, and `lib/seo.mjs` |
| Staff dashboard | `app/admin/page.jsx`, `components/admin/`, styles in `app/admin/admin.css` |

Styles load in this order, and later files win: `app/globals.css` (base layout) → `app/design.css`
(brand colours in `:root`) → `app/handcrafted.css` (the current look, one block per section in
page order). Change a section in its block in `handcrafted.css`; do not add "fix" rules at the end.

## Security

- Secrets live only in environment variables (`.env.local` locally, Vercel settings in production) and are never committed. `.env*` and `.data/` are git-ignored.
- Staff sign-in: the owner logs in with `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH` from the hosting settings; everyone else gets their own account, created by the owner under **Staff & partners** (no self sign-up). Passwords are scrypt-hashed, new accounts must change their temporary password, and optional two-step login works with any authenticator app.
- Sessions are stored in the database: signing out, disabling an account or "sign out on every device" takes effect at once. Sessions end after 30 minutes idle or 8 hours. Accounts lock for 15 minutes after 8 failed sign-ins.
- Roles (`lib/roles.mjs`): Owner, Manager, Employee, Care executive (Ovira Work only: the Android app, or `/work` in a browser on a device the owner approved), Data entry, Partner. The server checks every request; employees see only enquiries assigned to them, data-entry staff can add enquiries but not list them, partners see only referrals sent to them (phone and message only after accepting). Only the owner can export enquiries, change the public phone/WhatsApp/email (after re-entering the password), manage accounts or read the activity log.
- Staff phone app (`android/ovira-work`, server side in `lib/staff-app.mjs`): the locked company phones. Staff call, WhatsApp, SMS and email clients by name only; numbers and email addresses never reach the phone. Phones are approved, blocked and unlocked in **Staff phones**. See `android/ovira-work/README.md`.
- The activity log (`audit_log` table) records sign-ins, list views, opened enquiries, changes, exports, imports, refused actions and partner activity, without storing lead details.
- Optional email alerts (from the connected Titan mailbox, to `ALERT_EMAIL_TO` or the mailbox itself) for new enquiries, exports, contact-detail changes and new-device sign-ins. Alerts contain a reference only, never a name or phone number.
- Every write checks the request origin; inputs are validated on the server; uploads are checked by file signature and size.
- Security headers (CSP, HSTS, frame and content-type protection) are set in `next.config.mjs`.
- Enquiry forms collect contact details only; never add diagnosis or medical-record fields, and never send lead data to analytics.
- Database queries always use placeholders (`?`), never text joined into SQL. Lists are indexed and capped.
- A friendly error page (`app/(site)/error.jsx`, `app/global-error.jsx`) replaces any crash; server logs hold error messages only, never visitor details.

## Before every release

1. `npm run lint`: must report 0 errors (warnings are for tidying later).
2. `npm test`: checks sign-in, request checks and the enquiry form against a throwaway database.
   `npm run test:live`: after a build, uses the whole site from outside and in a browser, with test data and no internet.
3. `npm audit --omit=dev`: must report 0 high or critical issues.
4. `npm run build`, then `npm run test:e2e`: opens the main pages, the contact form and the admin sign-in in a real browser on desktop and phone (first time only: `npx playwright install chromium`).

GitHub runs all of these automatically on every push and pull request (`.github/workflows/ci.yml`). Vercel builds a preview link for every branch: check it there before merging into `main`.

## Run locally

Requires Node.js 24.x.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

The local development command uses Webpack to avoid Turbopack persistence-cache failures in synced Windows folders such as OneDrive. Production builds remain unchanged.

Open http://localhost:3000 for the website or http://localhost:3000/admin for the admin panel.

Set `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, and `ADMIN_SESSION_SECRET` in `.env.local` before using the admin panel. `npm run admin:password` generates a password and its scrypt hash; save the password in a password manager and put only the hash in the environment file. Generate a session secret with `npm run admin:secret`. Keep `.env.local` private; it is excluded from Git.

## Data and deployment

Local development uses SQLite at `.data/ovira.sqlite` and stores uploads under `.data/media/`. Keep these files on persistent storage and include them in protected backups; the database contains appointment and contact information. `OVIRA_DB_PATH` can change the database file location.

For Vercel, the site uses Supabase: Postgres for content, leads and appointments, and Supabase Storage for admin image uploads. See **Deploy on Vercel with Supabase** below. The local SQLite database and uploaded files are not copied automatically to Supabase; transfer them deliberately if needed, and do not commit `.data/`.

On other production hosts, SQLite and uploads can remain under `.data/` if the host provides persistent storage. Use HTTPS and set `APP_ORIGIN` to the exact public origin. The admin uses an HttpOnly session cookie backed by the `sessions` table. Rotating `ADMIN_SESSION_SECRET` signs everyone out. Use a single application instance for SQLite and configure host-level rate limits; set `TRUSTED_CLIENT_IP_HEADER` only when a trusted proxy overwrites that header.

Before deployment, run `npm run build` and `npm start`. Verify that a test appointment appears in Enquiries, update its status, publish a test blog, and confirm published content and contact changes appear on the public site. Do not enter medical information in the appointment form or staff notes.

## Deploy on Vercel with Supabase

1. **Create the database and image storage.** In Supabase, open your project → **SQL Editor** → **New query**, paste all of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**. It creates the tables, applies the image-metadata compatibility migration, turns on row-level security, adds starter articles, myths, slides and contact details, and creates the public `ovira-media` image bucket. PostgreSQL stores editable content, leads, appointments, and image metadata; Supabase Storage stores uploaded image files. Running the SQL again is safe.
2. **Create the admin login.** Run `npm run admin:password -- "your strong password"` (12+ characters). It prints `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET`.
3. **Add environment variables** in Vercel → Project → **Settings** → **Environment Variables** (**Production** only; previews ignore the live database, storage and alerts and accept only `PREVIEW_DATABASE_URL`, `PREVIEW_SUPABASE_URL` and `PREVIEW_SUPABASE_SERVICE_ROLE_KEY`):

   | Name | Where to find it |
   | --- | --- |
   | `DATABASE_URL` | Supabase → **Connect** → **Transaction pooler** connection string (port 6543), with your database password filled in |
   | `SUPABASE_URL` | Supabase → Project Settings → **API** → Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → **API** → `service_role` secret key (never share it or expose it in the browser) |
   | `SUPABASE_STORAGE_BUCKET` | Optional; use `ovira-media` to match the bucket created by the SQL |
   | `ADMIN_USERNAME` | Any login name you choose, for example `admin` |
   | `ADMIN_PASSWORD_HASH` | From step 2 |
   | `ADMIN_SESSION_SECRET` | From step 2 |
   | `APP_ORIGIN` | Your live site address, for example `https://www.ovirascience.com` (no trailing slash) |

   Keep `regions` in [`vercel.json`](vercel.json) in the same city as the Supabase database (the build log prints the database region). The current database is in Seoul, so the site runs in `icn1`. If the database moves, for example to Mumbai, change it to `bom1`.

4. **Redeploy** from Vercel → Deployments → ⋯ → **Redeploy**.
5. **Check it:** send a test request from `/contact`, sign in at `/admin` and confirm it appears under Leads and Appointments. Upload an image under Media, verify it displays on the site, then edit and publish a test post to confirm database and Storage work together.

After signing in, the **Dashboard** shows a setup check for the database, image storage and site address. Each problem comes with the exact fix (wrong password, wrong connection string type, missing bucket, wrong key). If something on the live site looks wrong, check there first.

If `DATABASE_URL` is missing or the database cannot be reached, public pages still load from built-in content and the problem is logged in Vercel's function logs. Saving form requests and admin changes needs a working database.

`SUPABASE_SERVICE_ROLE_KEY` accepts either the legacy `service_role` key (`eyJ…`) or the newer secret key (`sb_secret_…`).

If the schema or starter content changes in code, regenerate the SQL with `npm run supabase:sql`.

## Google Ads conversions

Enquiries that arrive from a Google Ads click keep the click ID (`gclid`). In the admin panel, **Enquiries → Google Ads conversions** downloads a file with only those click IDs and times (no names or numbers). Upload it in Google Ads → Goals → Conversions → **Uploads**, using a conversion action named `Enquiry` (or add `&conversion=Your+name` to the download address). Upload at least weekly: Google accepts clicks up to 90 days old.

To count enquiries, calls and WhatsApp taps automatically instead, set `GOOGLE_ADS_ID` and the three label variables (see `.env.example`) and redeploy. The tag loads only for visitors who came from a Google ad and accepted cookies, and never sends form contents. Make only one of the two methods the *Primary* conversion for enquiries in Google Ads, otherwise each enquiry is counted twice.

## Google Tag Manager and Analytics

The Tag Manager container and Analytics 4 property IDs are in `lib/google-tags.mjs`. Both load on public pages only, after a visitor chooses **Accept** in the cookie notice, and never on previews, `/admin` or `/analytics`. The container already includes the Analytics property, so only one Google script is loaded and each visit is counted once. Do not paste a second Google snippet for the same IDs elsewhere. A tag from another company added in Tag Manager is blocked until its host is added to `googleTagsHosts`, and the privacy page must describe it first.

## Medical review and privacy contact

Set `MEDICAL_REVIEWER_NAME`, `MEDICAL_REVIEWER_CREDENTIALS` and optionally `MEDICAL_REVIEWER_URL` in Vercel to show "Medically reviewed by …" on every article and in its structured data. Only name a clinician who has actually reviewed the articles. `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL` fill the grievance contact on the privacy page (DPDP Act); without them the site email is used.

## Android admin app

`.github/workflows/android-app.yml` builds the signed APK and publishes it as the `android-app` GitHub release (it never commits the file). `/downloads/ovira-admin.apk` redirects there, and `/admin/app` shows the download button within an hour of the first build. It needs the `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` repository secrets. Keep the keystore itself in a password manager, never in the code or a shared folder.

## Search and sharing

Set `APP_ORIGIN` to the canonical production origin. The site generates canonical URLs, page metadata, social-sharing cards, organization and article structured data, `robots.txt`, and an XML sitemap at `/sitemap.xml`. Submit the sitemap to Google Search Console and Bing Webmaster Tools after deployment, and verify that the live pages and images are crawlable.

Keep published health content accurate, cite reputable medical sources, and have clinical claims reviewed by a qualified professional. Search rankings and AI-generated answers cannot be guaranteed. Backlinks are earned through useful content, relevant professional relationships, and legitimate editorial mentions; do not buy links or use automated link schemes.
