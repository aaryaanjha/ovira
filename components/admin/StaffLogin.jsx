"use client";

import { useState } from "react";
import { portals } from "./portals";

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
      <p className="admin-hint"><a href="/admin/app">Get the apps for your phone or computer</a></p>
      <a className="admin-back" href="/">← Back to the website</a>
    </div>
  </main>;
}
