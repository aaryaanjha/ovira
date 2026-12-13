"use client"; // Error boundaries must be Client Components.

// Last-resort page if the root layout itself fails. It replaces the whole document, so it uses
// plain inline styles instead of the site stylesheets.
export default function GlobalError({ retry }) {
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#fbf8f2", color: "#2c3e42", font: "16px/1.6 system-ui, sans-serif", textAlign: "center", padding: "24px" }}>
        <main>
          <h1 style={{ fontSize: "1.75rem", margin: "0 0 12px" }}>OVIRA is having a moment.</h1>
          <p style={{ margin: "0 0 20px" }}>Please try again shortly.</p>
          <button type="button" onClick={() => retry()} style={{ minHeight: 44, padding: "8px 20px", border: 0, borderRadius: 999, background: "#4a707a", color: "#fff", font: "inherit", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
