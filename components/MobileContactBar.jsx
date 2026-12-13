import { contactLinks } from "../lib/content.mjs";

// Phones only: a fixed bar so a visitor can call, WhatsApp or send an enquiry from any point on
// any page. It is plain links (no client script) and hidden from desktop layouts in handcrafted.css.
export default function MobileContactBar({ contact }) {
  const links = contactLinks(contact);
  return (
    <nav className="mobile-contact-bar" aria-label="Contact OVIRA">
      <a href={links.phone}><span aria-hidden="true">☎</span>Call</a>
      <a href={links.whatsapp} target="_blank" rel="nofollow noopener noreferrer"><span aria-hidden="true">◌</span>WhatsApp</a>
      <a className="is-primary" href="/appointment"><span aria-hidden="true">↗</span>Enquire</a>
    </nav>
  );
}
