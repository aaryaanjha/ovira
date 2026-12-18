import { existsSync } from "node:fs";
import path from "node:path";
import "../admin.css";
import InstallApp from "../../../components/admin/InstallApp";

export const metadata = {
  title: "Get the OVIRA Admin app",
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
};

// Download and install steps for every kind of device. The app holds no data itself: it opens the
// same secure admin panel, and each person signs in with the account the owner made for them.
// The APK is added to public/downloads/ by the "Android app" GitHub workflow once its signing-key
// secrets are saved. Until then, offer Chrome's "Install app" instead of a download that 404s.
const apkReady = existsSync(path.join(process.cwd(), "public", "downloads", "ovira-admin.apk"));

export default function AdminApp() {
  return <main className="admin-login">
    <div className="admin-login-card admin-app-download">
      <img src="/admin-app/icon-192.png" alt="" width="72" height="72" />
      <h1>OVIRA Admin app</h1>
      <p>For OVIRA staff and partner clinics. Sign in with the username and password the owner gave you.</p>

      <section>
        <h2>Android phone or tablet</h2>
        {apkReady ? <>
          <a className="admin-button primary" href="/downloads/ovira-admin.apk" download>Download the Android app (APK)</a>
          <ol>
            <li>Tap the button above and open the downloaded file.</li>
            <li>If Android asks, allow your browser to install apps (Settings → Install unknown apps), then tap <strong>Install</strong>.</li>
            <li>Open <strong>OVIRA Admin</strong> from your home screen.</li>
          </ol>
          <p className="admin-hint">Or, in Chrome, open this page's menu (⋮) and tap <strong>Install app</strong>.</p>
        </> : <ol>
          <li>Open <strong>www.ovirascience.com/admin</strong> in Chrome.</li>
          <li>Tap the menu (⋮), then <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</li>
          <li>Open <strong>OVIRA Admin</strong> from your home screen.</li>
        </ol>}
      </section>

      <section>
        <h2>iPhone or iPad</h2>
        <ol>
          <li>Open <strong>www.ovirascience.com/admin</strong> in Safari.</li>
          <li>Tap <strong>Share</strong> (the square with an arrow), then <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        </ol>
        <p className="admin-hint">Apple only allows app files from the App Store, so iPhones install it from Safari this way.</p>
      </section>

      <section>
        <h2>Windows, Mac or Chromebook</h2>
        <ol>
          <li>Open <strong>www.ovirascience.com/admin</strong> in Chrome or Edge.</li>
          <li>Click the install icon at the right of the address bar, or the button below, then <strong>Install</strong>.</li>
          <li>On a Mac with Safari: File → <strong>Add to Dock</strong>.</li>
        </ol>
        <InstallApp />
      </section>

      <a className="admin-button quiet" href="/admin">Go to sign-in</a>
    </div>
  </main>;
}
