import AppointmentForm from "../../../components/AppointmentForm";
import JsonLd from "../../../components/JsonLd";
import { contactLinks } from "../../../lib/content.mjs";
import { publicArticles, publicContact } from "../../../lib/store.mjs";
import { breadcrumbSchema, pageMetadata } from "../../../lib/seo.mjs";

// The local landing page: the Google Ads "IVF in Greater Noida West" ad and local searches land
// here. The enquiry form sits beside the first screen so a visitor can act without scrolling.
// Keep every statement checkable: no success rates, prices, guarantees or doctor credentials.
export const metadata = pageMetadata({
  title: "IVF & Fertility Consultation in Greater Noida West | OVIRA",
  description: "Talk to OVIRA's care team in Greater Noida West (Noida Extension) about IVF or fertility treatment. Request a call back, call or WhatsApp to book a specialist consultation.",
  path: "/ivf-greater-noida-west",
  keywords: ["IVF Greater Noida West", "IVF centre Noida Extension", "fertility clinic Greater Noida West", "IVF consultation Noida", "fertility specialist Greater Noida", "IVF Ghaziabad", "IUI Greater Noida West", "infertility treatment Noida Extension"],
});

const areas = ["Greater Noida West (Noida Extension)", "Gaur City and Gaur Chowk", "Greater Noida", "Noida", "Ghaziabad and Indirapuram", "Rest of Delhi NCR"];

const reasons = [
  { title: "You have been trying for a while", text: "Many specialists suggest a check-up after 12 months of trying, or after 6 months if the woman is 35 or older.", slug: "fertility-first-steps" },
  { title: "Irregular periods or PCOS", text: "Irregular cycles often mean ovulation is irregular too, and there are several ways to work out the right next step.", slug: "pcos-and-infertility" },
  { title: "Thinking about IUI or IVF", text: "Understand how the two differ, and what a specialist looks at before recommending either.", slug: "ivf-vs-iui" },
  { title: "A previous cycle did not work", text: "A second conversation can help you understand what happened and what options remain.", slug: "failed-ivf-cycle-reasons-next-steps" },
  { title: "Questions about cost", text: "IVF costs depend on tests, medicines and the plan a specialist recommends. Ask us before you decide anything.", slug: "ivf-cost-in-india" },
  { title: "Fertility tests for both partners", text: "Infertility can involve either partner, so early tests usually include both of you.", slug: "fertility-tests-for-couples" },
];

function faqs(contact) {
  return [
    { q: "Where is OVIRA in Greater Noida West?", a: "Our office is at " + contact.address + ". Call or WhatsApp us on " + contact.phone + " before visiting so we can plan your conversation." },
    { q: "Do I need a referral or reports to contact you?", a: "No. You can call, WhatsApp or leave your number without a referral. If you already have test reports, keep them ready for your consultation, but please do not send medical records through the website form." },
    { q: "Is sending the form the same as booking an appointment?", a: "No. The form asks our care team to call you back. We confirm the date, time and specialist with you directly on that call." },
    { q: "How much does IVF cost in Greater Noida West?", a: "It depends on the tests, medicines and treatment plan a specialist recommends for you, so no honest single number exists. Our care team can explain consultation charges and what usually affects the total before you commit to anything." },
    { q: "Can you guarantee IVF will work?", a: "No one can honestly guarantee a pregnancy. Results depend on age, the cause of infertility and other individual factors, which a specialist will discuss with you." },
  ];
}

export default async function Page() {
  const [contact, articles] = await Promise.all([publicContact(), publicArticles()]);
  const links = contactLinks(contact, "Hello OVIRA, I am in Greater Noida West / Noida and would like to know about an IVF or fertility consultation.");
  const published = new Set(articles.map(article => article.slug || article.id));
  const questions = faqs(contact);
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions.map(item => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
  };
  return (
    <main className="local-page">
      <JsonLd data={breadcrumbSchema("IVF consultation in Greater Noida West", "/ivf-greater-noida-west")} />
      <JsonLd data={faqSchema} />
      <section className="contact-section local-hero">
        <div className="wrap appointment-layout">
          <div className="local-hero-copy">
            <p className="eyebrow">Greater Noida West · Noida Extension</p>
            <h1>IVF &amp; fertility consultation <br /><em>in Greater Noida West.</em></h1>
            <p className="local-lead">Talk to the OVIRA care team about IVF, IUI or fertility tests. We call you back, answer your questions in plain language and help you book a consultation with a fertility specialist.</p>
            <div className="local-actions">
              <a className="button button-primary" href={links.phone}>Call {contact.phone}</a>
              <a className="button button-outline" href={links.whatsapp} target="_blank" rel="nofollow noopener noreferrer">WhatsApp us</a>
            </div>
            <ul className="gd-book-points local-points">
              <li>A call back from a real person on our care team</li>
              <li>Help understanding common tests and preparing questions</li>
              <li>No obligation to start treatment</li>
            </ul>
          </div>
          <AppointmentForm title="Request a call back" intro="Leave your name and number. We will call to understand what you need and help you book a consultation." />
        </div>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">Why people get in touch</p>
        <h2>Is now a good time to talk to someone?</h2>
        <div className="appointment-expectations-grid local-reasons">
          {reasons.map(item => <article key={item.title}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
            {published.has(item.slug) && <a className="text-link" href={"/article/" + item.slug}>Read the guide <span aria-hidden="true">→</span></a>}
          </article>)}
        </div>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">How it works</p>
        <h2>From first call to consultation</h2>
        <div className="appointment-expectations-grid">
          <article><h3>1. Reach out</h3><p>Call, WhatsApp or leave your number. Tell us only what you are comfortable sharing.</p></article>
          <article><h3>2. Talk it through</h3><p>Our care team explains the usual first steps and answers questions about tests, timing and costs.</p></article>
          <article><h3>3. Meet a specialist</h3><p>If you want to go ahead, we help you book a consultation with a fertility specialist at a time that suits you.</p></article>
        </div>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">Areas we serve</p>
        <h2>Close to home in Delhi NCR</h2>
        <p>Our office is in Golden-i, Tech Zone 4, Greater Noida West. You can also ask for a <a className="text-link" href="/home-visit-fertility-consultation">home visit from our care team</a>. People contact us from:</p>
        <ul className="local-areas">{areas.map(area => <li key={area}>{area}</li>)}</ul>
        <address className="local-address">{contact.address}</address>
        {contact.mapsUrl && <p><a className="text-link" href={contact.mapsUrl} target="_blank" rel="noreferrer">Open in Maps ↗</a></p>}
      </section>

      <section className="section faq-home" aria-labelledby="local-faq-title">
        <div className="wrap faq-grid">
          <div className="faq-intro">
            <p className="eyebrow">Quick answers</p>
            <h2 id="local-faq-title">Before you <br /><em>get in touch.</em></h2>
            <p>Anything else? Our care team is a call or message away.</p>
            <a className="button button-primary" href="#appointment-form">Request a call back <span aria-hidden="true">↑</span></a>
          </div>
          <div className="faq-list">
            {questions.map((item, index) => <details className="faq-item" key={item.q} open={index === 0}>
              <summary><span>{item.q}</span><span className="faq-sign" aria-hidden="true" /></summary>
              <div className="faq-answer"><p>{item.a}</p></div>
            </details>)}
          </div>
        </div>
      </section>
    </main>
  );
}
