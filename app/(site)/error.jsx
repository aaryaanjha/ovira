"use client"; // Error boundaries must be Client Components.

import Link from "next/link";

// Shown inside the normal header and footer when a public page fails to load (for example a
// database timeout). Visitors can retry or reach the team directly, so a lead is never lost.
export default function SiteError({ retry }) {
  return (
    <main className="wrap page-hero" aria-labelledby="error-title">
      <p className="eyebrow">Something went wrong</p>
      <h1 id="error-title">This page could not load right now.</h1>
      <p>Please try again in a moment. You can still call or WhatsApp our care team.</p>
      <div className="hero-actions" style={{ justifyContent: "center", marginTop: "28px" }}>
        <button type="button" className="button button-primary" onClick={() => retry()}>Try again</button>
        <Link className="text-link" href="/appointment">Contact our care team</Link>
      </div>
    </main>
  );
}
