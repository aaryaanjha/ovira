import AppointmentForm from "../../../components/AppointmentForm";
import JsonLd from "../../../components/JsonLd";
import { contactLinks } from "../../../lib/content.mjs";
import { faqSchema } from "../../../lib/faq.mjs";
import { areaSentence, areaServedSchema, districts, states } from "../../../lib/locations.mjs";
import { breadcrumbSchema, pageMetadata, siteUrl } from "../../../lib/seo.mjs";
import { publicContact } from "../../../lib/store.mjs";

// One page for the home-visit service in every district, instead of a page per city (see the note
// in lib/locations.mjs). It describes an information visit: never suggest that examinations, tests
// or treatment happen at home, or name a doctor, price or result.
const path = "/home-visit-fertility-consultation";

export const metadata = pageMetadata({
  title: "Fertility & IVF Home Visits in Delhi NCR | OVIRA",
  description: "OVIRA's care team visits couples at home in Noida, Ghaziabad, Delhi, Gurugram, Faridabad and nearby districts to explain IVF and fertility options in person.",
  path,
  keywords: ["fertility consultation at home", "IVF home visit Delhi NCR", "IVF counselling at home", "fertility home visit Noida", "IVF guidance at home Ghaziabad", "fertility advice at home Gurugram"],
});

const topics = [
  { title: "Your questions first", text: "What you have tried so far, what is worrying you and what you would like to understand. Share only what you are comfortable with." },
  { title: "How treatment works", text: "A short presentation on ovulation, common fertility tests, IUI and IVF, in plain language and at your pace." },
  { title: "Planning the next step", text: "What to take to a specialist, which questions to ask, and help booking a consultation if you want one." },
];

const prepare = [
  "A quiet hour and a place to sit together. Partners are welcome to join, and so is anyone you would like with you.",
  "A list of your questions, including the ones that feel small.",
  "Earlier test reports, if you have them. Keep them for your own reference and for the specialist; please do not send them through the website.",
];

// The team's guidance after the visit, as described by the owner (Dec 2026). Worded so that it never
// promises a pregnancy or suggests the team gives medical care.
const support = [
  { title: "If you choose treatment", text: "We help you prepare for appointments, understand each step of the procedure and keep track of what comes next." },
  { title: "During pregnancy", text: "If treatment leads to a pregnancy, we stay in touch through to delivery, for questions and practical guidance between your doctor’s appointments." },
  { title: "After delivery", text: "The conversation does not end at the hospital. You can still call us with questions once your baby is home." },
];

function questions(contact) {
  return [
    { question: "What happens on an OVIRA home visit?", answer: "Someone from OVIRA's care team sits with you at home, explains fertility and IVF options through a short presentation, answers your questions in person and helps you plan the next step." },
    { question: "Is a home visit a medical examination?", answer: "No. It is an information visit. The care team does not diagnose, prescribe or carry out tests or treatment at home. Advice about your own tests and treatment comes from a qualified fertility specialist who reviews your history." },
    { question: "Do you stay in touch after the visit?", answer: "Yes. If you decide to go ahead, OVIRA's care team guides you through the procedure and, if treatment leads to a pregnancy, up to delivery and afterwards. The team gives information and support; your medical care always comes from your own doctors." },
    { question: "Which areas do you visit?", answer: `The care team visits couples in every town and village of ${areaSentence} districts, across Delhi NCR, Uttar Pradesh, Haryana and Uttarakhand. You can check your town, village or PIN code on the contact page.` },
    { question: "How do I ask for a home visit?", answer: `Send the form on this page with your name, phone number and area, or call or WhatsApp ${contact.phone}. The team calls you back to agree the day, the time and anything else you would like to know before the visit.` },
    { question: "Will you be discreet?", answer: "Tell us on the call how you would like us to reach you and what suits your household, and we will plan around it. Your details are kept private and used only to respond to your request." },
    { question: "Do we have to start treatment after a visit?", answer: "No. A visit does not commit you to anything. Take the time you need, and ask as many questions as you like before deciding." },
  ];
}

export default async function Page() {
  const contact = await publicContact();
  const links = contactLinks(contact, "Hello OVIRA, I would like to ask about a home visit from your care team.");
  const faqs = questions(contact);
  const serviceSchema = {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": siteUrl(path + "#service"),
    name: "Fertility and IVF information visits at home",
    serviceType: "Fertility and IVF information and guidance",
    description: "A home visit from OVIRA's care team to explain fertility and IVF options and answer questions. It is not a medical examination or treatment.",
    url: siteUrl(path),
    provider: { "@id": siteUrl("/#organization") },
    areaServed: areaServedSchema,
  };
  return (
    <main className="local-page">
      <JsonLd data={breadcrumbSchema("Fertility home visits", path)} />
      <JsonLd data={serviceSchema} />
      <JsonLd data={faqSchema(faqs, siteUrl(path))} />
      <section className="contact-section local-hero">
        <div className="wrap appointment-layout">
          <div className="local-hero-copy">
            <p className="eyebrow">Home visits · Delhi NCR, UP, Haryana and Uttarakhand</p>
            <h1>Fertility &amp; IVF guidance, <br /><em>in your own home.</em></h1>
            <p className="local-lead">Some conversations are easier on your own sofa. OVIRA’s care team comes to you, explains fertility and IVF options in plain language and answers your questions face to face.</p>
            <div className="local-actions">
              <a className="button button-primary" href={links.phone}>Call {contact.phone}</a>
              <a className="button button-outline" href={links.whatsapp} target="_blank" rel="nofollow noopener noreferrer">WhatsApp us</a>
            </div>
            <ul className="gd-book-points local-points">
              <li>For couples in {districts.length} districts, towns and villages included</li>
              <li>Time for both partners’ questions</li>
              <li>Guidance that continues after the visit, for as long as you want it</li>
              <li>No obligation to start treatment</li>
            </ul>
          </div>
          <AppointmentForm askArea submitLabel="Request a home visit" title="Request a home visit" intro="Leave your name, number and area. We will call you to agree a day and time that suits you." />
        </div>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">During the visit</p>
        <h2>What we talk about</h2>
        <div className="appointment-expectations-grid">
          {topics.map(item => <article key={item.title}><h3>{item.title}</h3><p>{item.text}</p></article>)}
        </div>
        <p className="appointment-expectations-note">A home visit is for information. It is not a medical examination, and no tests or treatment are done at home. Decisions about treatment belong with a qualified fertility specialist who knows your history.</p>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">After the visit</p>
        <h2>We stay with you</h2>
        <div className="appointment-expectations-grid">
          {support.map(item => <article key={item.title}><h3>{item.title}</h3><p>{item.text}</p></article>)}
        </div>
        <p className="appointment-expectations-note">This is information and support alongside your medical care, not a replacement for it. No treatment can guarantee a pregnancy.</p>
      </section>

      <section className="wrap appointment-expectations">
        <p className="eyebrow">Before we come</p>
        <h2>How to prepare</h2>
        <ul className="gd-book-points local-points">{prepare.map(item => <li key={item}>{item}</li>)}</ul>
        <p className="local-more">Useful reading: <a className="text-link" href="/article/fertility-first-steps">preparing for a first fertility consultation</a>, <a className="text-link" href="/article/ivf-vs-iui">the difference between IVF and IUI</a> and <a className="text-link" href="/article/ivf-cost-in-india">what affects the cost of IVF</a>.</p>
      </section>

      <section className="wrap appointment-expectations" aria-labelledby="visit-areas">
        <p className="eyebrow">Where we visit</p>
        <h2 id="visit-areas">Districts our care team covers</h2>
        <div className="appointment-expectations-grid">
          {states.map(state => <article key={state}>
            <h3>{state}</h3>
            <p>{districts.filter(district => district.state === state).map(district => district.name).join(", ")}</p>
          </article>)}
        </div>
        <p className="local-more"><a className="text-link" href="/contact#areas-we-serve">Check your town, village or PIN code <span aria-hidden="true">→</span></a></p>
      </section>

      <section className="section faq-home" aria-labelledby="visit-faq-title">
        <div className="wrap faq-grid">
          <div className="faq-intro">
            <p className="eyebrow">Quick answers</p>
            <h2 id="visit-faq-title">About <br /><em>home visits.</em></h2>
            <p>Anything else? Call or message us and ask.</p>
            <a className="button button-primary" href="#appointment-form">Request a home visit <span aria-hidden="true">↑</span></a>
          </div>
          <div className="faq-list">
            {faqs.map((item, index) => <details className="faq-item" key={item.question} open={index === 0}>
              <summary><span>{item.question}</span><span className="faq-sign" aria-hidden="true" /></summary>
              <div className="faq-answer"><p>{item.answer}</p></div>
            </details>)}
          </div>
        </div>
      </section>
    </main>
  );
}
