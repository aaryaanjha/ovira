import { medicalReviewer } from "../lib/reviewer.mjs";

// "Medically reviewed by …" line under an article heading. Shows only when a real reviewer is
// configured (see lib/reviewer.mjs).
export default function ReviewedBy() {
  const reviewer = medicalReviewer();
  if (!reviewer) return null;
  const name = reviewer.url ? <a href={reviewer.url} rel="noopener">{reviewer.name}</a> : reviewer.name;
  return <p className="article-reviewer">Medically reviewed by {name}{reviewer.credentials ? ", " + reviewer.credentials : ""}</p>;
}
