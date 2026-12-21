// The qualified clinician who medically reviews the health articles. Health pages are judged on
// who stands behind them, so name a real reviewer here, but only one who has actually agreed and
// reviewed the content: never invent a name or credentials. Set in the hosting environment:
//   MEDICAL_REVIEWER_NAME         for example "Dr. A. Sharma"
//   MEDICAL_REVIEWER_CREDENTIALS  for example "MBBS, MS (Obstetrics & Gynaecology)"
//   MEDICAL_REVIEWER_URL          optional public profile page (https://...)
// Until a name is set, nothing is shown and the articles stay authored by OVIRA.
const text = (name, max) => String(process.env[name] || "").trim().slice(0, max);

export function medicalReviewer() {
  const name = text("MEDICAL_REVIEWER_NAME", 80);
  if (!name) return null;
  const url = text("MEDICAL_REVIEWER_URL", 300);
  return { name, credentials: text("MEDICAL_REVIEWER_CREDENTIALS", 120), url: /^https:\/\/[^\s"<>]+$/.test(url) ? url : "" };
}

// schema.org Person for the reviewer, or undefined when none is configured.
export function reviewerSchema(reviewer = medicalReviewer()) {
  if (!reviewer) return undefined;
  return {
    "@type": "Person", name: reviewer.name,
    ...(reviewer.credentials ? { hasCredential: { "@type": "EducationalOccupationalCredential", name: reviewer.credentials } } : {}),
    ...(reviewer.url ? { url: reviewer.url } : {}),
  };
}
