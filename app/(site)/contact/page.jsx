import AppointmentForm from "../../../components/AppointmentForm";
import JsonLd from "../../../components/JsonLd";
import { ContactLines } from "../../../components/PublicContent";
import { publicContact } from "../../../lib/store.mjs";
import { breadcrumbSchema, pageMetadata, siteUrl } from "../../../lib/seo.mjs";
import { contactPageFaqs, faqSchema } from "../../../lib/faq.mjs";

export const metadata = pageMetadata({
  title: "Book a Fertility Consultation Call Back | OVIRA",
  description: "Book a call-back fertility or IVF consultation with OVIRA in Greater Noida West, Delhi NCR. Call, WhatsApp, email or send the short enquiry form.",
  path: "/contact",
  keywords: ["contact OVIRA", "book fertility consultation", "fertility consultation call back", "fertility consultation Greater Noida West", "IVF enquiry Noida Extension", "fertility enquiry Delhi NCR", "fertility enquiry", "IVF enquiry", "fertility appointment", "IVF questions"],
});

export default async function Page() {
  const contact = await publicContact();
  const faqs = contactPageFaqs(contact);
  const contactPageSchema = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: "Contact OVIRA: Fertility and IVF Enquiries",
    url: siteUrl("/contact"),
    mainEntity: { "@id": siteUrl("/#organization") },
  };
  return (
    <main><JsonLd data={breadcrumbSchema("Contact OVIRA", "/contact")} /><JsonLd data={contactPageSchema} /><JsonLd data={faqSchema(faqs, siteUrl("/contact"))} />
      <section className="page-hero wrap">
        <p className="eyebrow">A thoughtful first step</p>
        <h1>Contact OVIRA about <br /><em>fertility &amp; IVF care.</em></h1>
        <p>To book a call-back consultation, send the short form below with your name and phone number and choose a phone call. OVIRA’s care team will call you back to confirm availability. You can also call or WhatsApp {contact.phone}. Our head office is in Greater Noida West (Noida Extension), Delhi NCR.</p>
        <p className="page-hero-links">Before you get in touch: <a href="/article/fertility-first-steps">what to expect at a first fertility consultation</a> · <a href="/myths">common IVF myths and facts</a></p>
      </section>
      <section className="contact-section">
        <div className="wrap appointment-layout">
          <AppointmentForm />
          <aside className="appointment-aside">
            <p className="eyebrow">Contact information</p>
            <h2>{contact.companyName}</h2>
            <div className="company-address">
              <h3>Address</h3>
              <address>{contact.address}</address>
              {contact.mapsUrl && <a className="company-map" href={contact.mapsUrl} target="_blank" rel="noreferrer">Open in Maps ↗</a>}
            </div>
            <ContactLines contact={contact} />
            <p className="privacy-note">Your details are kept private and used only to respond to your request.</p>
          </aside>
        </div>
      </section>
      <section className="wrap appointment-expectations">
        <p className="eyebrow">A thoughtful first step</p>
        <h2>What happens after you reach out?</h2>
        <div className="appointment-expectations-grid">
          <article><h3>1. Choose how to connect</h3><p>Share your contact preference and, if helpful, a preferred date or time for a conversation.</p></article>
          <article><h3>2. We follow up</h3><p>Our team will use the details you provide to respond. Availability and timing are confirmed directly with you.</p></article>
          <article><h3>3. Decide on next steps</h3><p>A request is not a confirmed appointment or medical advice. You can ask questions before deciding what to do next.</p></article>
        </div>
        <p className="appointment-expectations-note">Please do not include medical records or sensitive health information in an initial enquiry.</p>
      </section>
      <section className="section faq-home" aria-labelledby="contact-faq-title">
        <div className="wrap faq-grid">
          <div className="faq-intro">
            <p className="eyebrow">Booking and enquiries</p>
            <h2 id="contact-faq-title">Questions about <br /><em>getting in touch.</em></h2>
            <p>How to book a call back, who to contact and what happens next.</p>
          </div>
          <div className="faq-list">
            {faqs.map((item, index) => (
              <details className="faq-item" key={item.question} open={index === 0}>
                <summary><span>{item.question}</span><span className="faq-sign" aria-hidden="true" /></summary>
                <div className="faq-answer">
                  <p>{item.answer}</p>
                  {item.href && item.href !== "/contact" && <a className="text-link" href={item.href}>Read the full guide <span aria-hidden="true">→</span></a>}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
