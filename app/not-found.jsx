import SiteHeader from "../components/SiteHeader";
import MobileContactBar from "../components/MobileContactBar";
import { contactLinks } from "../lib/content.mjs";
import { publicContact } from "../lib/store.mjs";

// Shown for any address that does not exist. Visitors often arrive here from an old link or an ad,
// so keep the site header and give them a direct way to call, WhatsApp or enquire instead of a dead end.
export default async function NotFound() {
  const contact = await publicContact().catch(() => null);
  const links = contact ? contactLinks(contact) : null;
  return <>
    <SiteHeader />
    <main className="wrap page-hero" aria-labelledby="not-found-title">
      <p className="eyebrow">Page not found</p>
      <h1 id="not-found-title">Let&apos;s help you find <br /><em>the right next step.</em></h1>
      <p>The page may have moved or the address may be incorrect. Our care team is happy to help.</p>
      <div className="hero-actions" style={{ justifyContent: "center", marginTop: "28px", flexWrap: "wrap" }}>
        <a className="button button-primary" href="/contact">Contact our care team</a>
        {links && <a className="button button-outline" href={links.phone}>Call {contact.phone}</a>}
        {links && <a className="button button-outline" href={links.whatsapp} target="_blank" rel="nofollow noopener noreferrer">WhatsApp us</a>}
      </div>
      <p style={{ margin: "28px 0 96px" }}>
        <a className="text-link" href="/">Home</a> · <a className="text-link" href="/ivf-blog">IVF guides</a> · <a className="text-link" href="/myths">Myths &amp; facts</a>
      </p>
    </main>
    {contact && <MobileContactBar contact={contact} />}
  </>;
}
