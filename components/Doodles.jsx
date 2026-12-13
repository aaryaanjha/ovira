// Small hand-drawn SVG marks used to give sections a less templated, hand-made feel.
// They are decorative only and hidden from assistive technology.

export function Scribble({ className = "" }) {
  return <svg className={"doodle doodle-scribble " + className} viewBox="0 0 220 24" aria-hidden="true" focusable="false" preserveAspectRatio="none">
    <path d="M3 15c22-6 46-9 70-8 18 1 30 5 48 4 25-1 46-8 70-7 10 0 17 2 26 5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M30 20c30-4 62-5 92-3 22 1 44-1 66-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
  </svg>;
}

export function Sprig({ className = "" }) {
  return <svg className={"doodle doodle-sprig " + className} viewBox="0 0 120 160" aria-hidden="true" focusable="false">
    <path d="M60 156C58 120 62 80 70 40 74 24 80 12 88 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M64 118c-16-4-30-16-34-32 16 2 30 14 34 32zM67 88c14-6 30-4 40 6-14 8-30 6-40-6zM68 62c-12-6-20-18-20-32 12 6 20 18 20 32zM76 36c10-8 24-10 34-4-10 10-24 10-34 4z" fill="currentColor" opacity=".9" />
  </svg>;
}

export function Wave({ className = "" }) {
  return <svg className={"doodle-wave " + className} viewBox="0 0 1440 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path d="M0 22C120 8 220 34 360 24S600 4 760 16s300 24 440 10 200-8 240-4V40H0z" fill="currentColor" />
  </svg>;
}
