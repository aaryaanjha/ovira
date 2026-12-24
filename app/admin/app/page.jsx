import "../admin.css";

export const metadata = {
  title: "The OVIRA apps",
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
};

// Checked again every hour, so the download button appears by itself after the first build.
export const revalidate = 3600;

const apps = [
  { name: "Admin portal", path: "/admin", icon: "/admin-app/icon-192.png", for: "For the owner and managers: enquiries, staff, phones, website and settings." },
  { name: "Staff portal", path: "/staff", icon: "/admin-app/staff-192.png", for: "For the backend team: call new enquiries, confirm them and assign a care executive." },
  { name: "Ovira Work", path: "/work", icon: "/admin-app/work-192.png", for: "For care executives: clients by name, WhatsApp and mail. Calls and SMS work on the locked company phone." },
];

// The three apps and how to install them. They hold no data themselves: each opens its secure
// portal, and each person signs in with the account the owner made for them.
// The "Android app" GitHub workflow publishes the APK as a GitHub release (not into the code), and
// /downloads/ovira-admin.apk redirects there (next.config.mjs). Offered only once it exists.
const apkReleaseUrl = "https://github.com/aaryaanjha/ovira/releases/download/android-app/ovira-admin.apk";

async function apkPublished() {
  try {
    const response = await fetch(apkReleaseUrl, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) });
    return response.status >= 200 && response.status < 400;
  } catch {
    return false;
  }
}

export default async function AdminApp() {
  const apkReady = await apkPublished();
  return <main className="admin-login">
    <div className="admin-login-card admin-app-download">
      <h1>The OVIRA apps</h1>
      <p>Three apps, one for each kind of work. Sign in with the username and password the owner gave you.</p>

      {apps.map(app => <section key={app.path} className="admin-app-choice">
        <img src={app.icon} alt="" width="56" height="56" />
        <div><h2>{app.name}</h2><p>{app.for}</p><a className="admin-button primary" href={app.path}>Open {app.name}</a></div>
      </section>)}

      <section>
        <h2>Install it on your device</h2>
        <p>Open your app with the button above first. Then:</p>
        <ul>
          <li><strong>Android:</strong> in Chrome, tap the menu (⋮), then <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
          <li><strong>iPhone or iPad:</strong> in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Enquiry alerts on an iPhone only work this way.</li>
          <li><strong>Windows, Mac or Chromebook:</strong> in Chrome or Edge, click the install icon in the address bar.</li>
        </ul>
        {apkReady && <p className="admin-hint">The admin portal is also available as an <a href="/downloads/ovira-admin.apk" download>Android app file (APK)</a>.</p>}
        <p className="admin-hint">Locked company phones get Ovira Work from the owner, not from here.</p>
      </section>
    </div>
  </main>;
}
