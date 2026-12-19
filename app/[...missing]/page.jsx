import { notFound, permanentRedirect } from "next/navigation";
import { tidyPath } from "../../lib/paths.mjs";

// Runs only for addresses no page matches. Capital letters or trailing punctuation picked up from a
// printed or pasted link ("/Contact", "/contact.") redirect to the real page; anything else is a 404.
export default async function Missing({ params, searchParams }) {
  const { missing } = await params;
  // Some characters (",", spaces) arrive still percent-encoded.
  const decode = segment => { try { return decodeURIComponent(segment); } catch { return segment; } };
  const raw = "/" + missing.join("/");
  const path = "/" + missing.map(decode).join("/");
  const tidy = tidyPath(path) || "/";
  if (tidy !== path && tidy !== raw) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) for (const item of [value].flat()) query.append(key, item);
    permanentRedirect(tidy + (query.size ? "?" + query : ""));
  }
  notFound();
}
