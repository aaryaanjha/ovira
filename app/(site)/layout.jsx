import SiteHeader from "../../components/SiteHeader";
import SiteFooter from "../../components/SiteFooter";
import JsonLd from "../../components/JsonLd";
import MobileContactBar from "../../components/MobileContactBar";
import Tracker from "../../components/Tracker";
import { publicContact, publicSocials } from "../../lib/store.mjs";
import { adsConfig } from "../../lib/ads.mjs";
import { googleTagsConfig } from "../../lib/google-tags.mjs";
import { postalAddress, siteUrl } from "../../lib/seo.mjs";
import { areaSentence, areaServedSchema } from "../../lib/locations.mjs";

// Public pages are served from cache and rebuilt in the background at most once a minute, so
// visitors never wait on the database. Admin changes refresh the cache straight away.
export const revalidate = 60;

export default async function SiteLayout({ children }) {
  const [contact, socials] = await Promise.all([publicContact(), publicSocials()]);
  const organizationId = siteUrl("/#organization");
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: "OVIRA",
        alternateName: ["Ovira", "OVIRA Science", "OVIRASCIENCE"],
        legalName: contact.companyName,
        url: siteUrl("/"),
        logo: { "@type": "ImageObject", url: siteUrl("/assets/ovira-logo.png") },
        email: contact.email || undefined,
        telephone: contact.phone || undefined,
        address: postalAddress(contact.address),
        description: "OVIRA, based in Greater Noida West (Delhi NCR), shares plain-language fertility and IVF information and takes fertility and IVF consultation enquiries by phone, WhatsApp, email or a call-back request form from couples in " + areaSentence + " districts.",
        // The towns and cities the care team takes enquiries from (lib/locations.mjs), within India.
        areaServed: [...areaServedSchema, { "@type": "Country", name: "India" }],
        knowsAbout: ["Fertility", "Infertility", "In vitro fertilisation (IVF)", "Intrauterine insemination (IUI)", "Polycystic ovary syndrome (PCOS)", "Ovulation", "Emotional wellbeing while trying to conceive"],
        // Two contact points: general enquiries, and booking a call-back consultation through the
        // contact page (the questions people ask AI assistants before getting in touch).
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "customer support",
            areaServed: "IN",
            telephone: contact.phone || undefined,
            email: contact.email || undefined,
          },
          {
            "@type": "ContactPoint",
            contactType: "appointment booking",
            name: "Fertility and IVF consultation call-back requests",
            areaServed: "IN",
            telephone: contact.phone || undefined,
            email: contact.email || undefined,
            url: siteUrl("/contact"),
          },
        ],
        // An empty sameAs list is reported as an invalid value, so leave it out until links exist.
        ...(socials.length ? { sameAs: socials.map(social => social.url) } : {}),
      },
      {
        "@type": "WebSite",
        "@id": siteUrl("/#website"),
        name: "OVIRA",
        alternateName: ["Ovira", "OVIRA Science"],
        url: siteUrl("/"),
        publisher: { "@id": organizationId },
        inLanguage: "en-IN",
      },
    ],
  };
  // The leaf column is decoration for the side space on wide screens (see "Page width and side
  // leaves" in handcrafted.css). It is hidden from assistive tech and never takes clicks.
  return <><SiteHeader /><JsonLd data={schema} /><div className="leaf-stage">{children}<div className="side-leaves" aria-hidden="true" /></div><SiteFooter contact={contact} socials={socials} /><MobileContactBar contact={contact} /><Tracker ads={adsConfig()} google={googleTagsConfig()} /></>;
}
