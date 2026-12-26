"use client";

import { useState } from "react";
import { portals } from "./portals";

// Signs this browser in to the Ovira Work dashboard with the same details, so a care executive types them
// once. The storage names are the ones app/work/bridge.js reads. A device the owner has not approved yet is
// put on their list, and the dashboard says it is waiting.
async function openWork(username, password, code) {
  try {
    let device = localStorage.getItem("ovira_work_device");
    if (!device) {
      device = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      localStorage.setItem("ovira_work_device", device);
    }
    const agent = navigator.userAgent;
    const model = (/iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android device" : "Computer") + " (Staff login)";
    const response = await fetch("/api/staff/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", credentials: "omit",
      body: JSON.stringify({ username, password, code, device, model, appVersion: "web", lock: "off" }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.data?.token) localStorage.setItem("ovira_work_token", result.data.token);
  } catch {} // Private windows may refuse storage; the dashboard then asks them to sign in.
  window.location.assign("/work");
}

// How each kind of device gets the app, shown on the staff sign-in page.
function GetTheApp() {
  return <section className="staff-get-app" aria-labelledby="get-app">
    <h2 id="get-app">Get the app</h2>
    <p><a className="admin-button primary" href="/downloads/ovira-work.apk" download>Download the company tablet app (APK)</a></p>
    <details>
      <summary>Company Android phone or tablet (care executives)</summary>
      <p><strong>Company devices only.</strong> This app clears the call history, so never put it on your own phone.</p>
      <ol>
        <li>On the company device, tap the download button above.</li>
        <li>Open the downloaded file. If Android asks, allow your browser to install apps, then tap Install.</li>
        <li>Open Ovira Work. If it asks, set it as the phone and SMS app.</li>
        <li>Ask the owner to approve the device, then sign in.</li>
      </ol>
      <p>To lock a device, the owner sets it up from a computer before any Google account is added to it.</p>
    </details>
    <details>
      <summary>Your own phone, iPhone, iPad or computer (care executives)</summary>
      <p>Sign in above to open the same dashboard in the browser. Calls, SMS, recording and location work only on the company tablet.</p>
      <ol>
        <li>Open <a href="/work">Ovira Work in the browser</a>.</li>
        <li>iPhone or iPad: in Safari, tap Share, then Add to Home Screen. Android or computer: in Chrome, open the menu and choose Install app or Add to Home screen.</li>
        <li>Open it from the new icon and sign in.</li>
        <li>Ask the owner to approve the device, then sign in again.</li>
      </ol>
    </details>
    <details>
      <summary>Office staff</summary>
      <ol>
        <li>Sign in above.</li>
        <li>iPhone or iPad: in Safari, tap Share, then Add to Home Screen. Android or computer: in Chrome, open the menu and choose Install app or Add to Home screen.</li>
      </ol>
    </details>
  </section>;
}

// `portal` is "admin" or "staff"; other pages with the same sign-in give their own title and hint.
export default function StaffLogin({ configured, problems = [], portal: key = "", title = "", hint = "", space = false }) {
  const portal = portals[key];
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const { username, password, code } = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ username, password, code, space }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (result.needsCode) setNeedsCode(true);
        throw new Error(result.error || "Sign-in failed. Try again.");
      }
      if (result.app) return await openWork(username, password, code);
      window.location.reload();
    } catch (loginError) {
      setError(loginError.message);
      setPending(false);
    }
  }
  return <main className="admin-login">
    <div className="admin-login-card">
      <a className="admin-brand" href="/"><img src="/assets/ovira-logo-192.webp" alt="" width="42" height="42" /> OVIRA</a>
      <h1>{title || portal.name}</h1>
      {(hint || portal) && <p className="admin-hint">{hint || portal.hint}</p>}
      {configured ? <form method="post" action="/api/admin/session" onSubmit={submit}>
        <label>Username<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" maxLength={250} required /></label>
        {needsCode && <label>Code from your authenticator app<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus /></label>}
        <button type="submit" className="admin-button primary" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      </form> : <div className="admin-error" role="alert">
        <p><strong>Staff sign-in is not set up yet.</strong></p>
        {problems.length > 0 && <ul className="admin-setup-list">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}
        <p>Add these in Vercel → Settings → Environment Variables for this project, then redeploy.</p>
      </div>}
      {error && <p className="admin-error" role="alert">{error}</p>}
      <p className="admin-hint">Accounts are created by the owner. Ask them if you need access.</p>
      {portal && <p className="admin-hint"><a href={portal.other.path}>{portal.other.text}</a></p>}
      {key === "staff" ? <GetTheApp /> : <p className="admin-hint"><a href="/admin/app">Get the apps for your phone or computer</a></p>}
      <a className="admin-back" href="/">← Back to the website</a>
    </div>
  </main>;
}
