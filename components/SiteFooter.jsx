import { contactLinks } from "../lib/content.mjs";
import Image from "next/image";
import { CookieSettingsLink } from "./Tracker";
import { footerPlaces } from "../lib/locations.mjs";

export default function SiteFooter({ contact, socials = [] }) {
  const links = contactLinks(contact);
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <a className="brand" href="/">
              <span className="brand-mark"><Image unoptimized src="/assets/ovira-logo-192.webp" alt="" width={40} height={40} sizes="40px" /></span>
              <span className="brand-word">OVIRA<small>Life Begins Here</small></span>
            </a>
            <p>Fertility information, thoughtful science, and support for every journey.</p>
          </div>
          <div className="footer-column">
            <h3>Explore</h3>
            <a href="/">Home</a><a href="/myths">Myths &amp; Facts</a><a href="/ivf-blog">Blogs</a>
            <a href="/about">About OVIRA</a><a href="/ivf-greater-noida-west">IVF in Greater Noida West</a><a href="/home-visit-fertility-consultation">Home visits</a>
          </div>
          <div className="footer-column">
            <h3>Get in touch</h3>
            <a href={links.phone}>{contact.phone}</a>
            <a href={links.whatsapp} target="_blank" rel="nofollow noopener noreferrer">WhatsApp us</a>
            <a href={links.email}>{contact.email}</a>
            {!!socials.length && <div className="footer-socials" role="group" aria-label="Social links">
              {socials.map(social => <a key={social.platform + social.url} href={social.url} target="_blank" rel="noreferrer">{social.platform}</a>)}
            </div>}
          </div>
          <div className="footer-column footer-company">
            <h3>Head office</h3>
            <p className="footer-company-name">{contact.companyName}</p>
            <address>{contact.address}</address>
            {contact.mapsUrl && <a href={contact.mapsUrl} target="_blank" rel="noreferrer">Open in Maps ↗</a>}
            <a href="/contact">Contact us ↗</a>
          </div>
        </div>
        <nav className="footer-areas" aria-label="Areas we serve">
          <span>Helping couples in</span>
          {footerPlaces.map(([place, district]) => <a key={place} href={"/contact#area-" + district}>{place}</a>)}
          <a href="/contact#areas-we-serve">All areas</a>
        </nav>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} OVIRA. All rights reserved.</span>
          <span className="footer-legal"><a href="/staff" rel="nofollow">Staff login</a><a href="/terms">Terms &amp; Conditions</a><a href="/privacy">Privacy Policy</a><CookieSettingsLink /></span>
        </div>
      </div>
    </footer>
  );
}
