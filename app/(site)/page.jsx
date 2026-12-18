import Image from "next/image";
import IVFCycle from "../../components/IVFCycle";
import { ContactRibbon, MythPreview, PopularGuides } from "../../components/PublicContent";
import BlogGrid from "../../components/BlogGrid";
import { articleSummary, contactLinks } from "../../lib/content.mjs";
import AppointmentForm from "../../components/AppointmentForm";
import { publicArticles, publicContact, publicMyths, publicSlides, publicTestimonials } from "../../lib/store.mjs";
import { pageMetadata } from "../../lib/seo.mjs";
import HeroBackdrop from "../../components/HeroBackdrop";
import { Scribble, Sprig, Wave } from "../../components/Doodles";
import JsonLd from "../../components/JsonLd";
import { contactFaq, homeFaqs } from "../../lib/faq.mjs";

export const metadata = pageMetadata({
  title: "OVIRA Science | IVF & Fertility Care in Greater Noida West",
  description: "Plain-language IVF and fertility guidance from OVIRA: IVF vs IUI, PCOS, ovulation and myths. Talk to our care team in Greater Noida West, Delhi NCR.",
  path: "/",
  keywords: ["fertility care India", "IVF guidance", "fertility consultation Greater Noida West", "IVF Delhi NCR", "IVF treatment", "fertility treatment", "IVF vs IUI", "PCOS and fertility", "IVF myths and facts", "fertility specialist"],
});

export default async function Home() {
  const [articles, contact, myths, slides, testimonials] = await Promise.all([
    publicArticles(), publicContact(), publicMyths(), publicSlides(), publicTestimonials(),
  ]);
  // The admin can switch every slide off; fall back to the bundled consultation photo so the hero
  // is never empty.
  const heroSlides = slides.length ? slides : [{
    id: "consultation",
    image: "/assets/ivf-consultation.webp",
    alt: "Fertility specialist listening during a consultation",
    caption: "Care that begins by listening",
  }];
  const wellbeingArticle = articles.find(article => article.id === "supporting-wellbeing");
  // "Where are you right now?" shortcuts. Each points at a published guide, so a link is only
  // shown when its article exists and can never break.
  const bySlug = new Map(articles.map(article => [article.slug || article.id, article]));
  const journeys = [
    { label: "Just starting to ask questions", note: "What a first consultation looks like", slug: "fertility-first-steps" },
    { label: "Thinking about IVF", note: "How IVF works, step by step", slug: "what-is-ivf" },
    { label: "Living with PCOS", note: "PCOS, ovulation and your options", slug: "pcos-and-infertility" },
    { label: "Heard something worrying", note: "Common IVF myths, and the facts", href: "/myths" },
  ].map(item => ({ ...item, href: item.href || (bySlug.has(item.slug) ? "/article/" + encodeURIComponent(item.slug) : null) }))
    .filter(item => item.href);
  // Latest three guides for the blog section, with a reading time worked out the same way as the article page.
  const blogItems = articles.slice(0, 3).map(article => {
    const words = [article.quickAnswer, article.intro, ...(article.sections || []).flat(), ...(article.faqs || []).flatMap(item => [item.q, item.a])].join(" ").trim().split(/\s+/).length;
    return {
      href: "/article/" + encodeURIComponent(article.slug || article.id),
      title: article.title,
      category: article.category,
      image: article.cardImage || article.featuredImage || "",
      minutes: Math.max(1, Math.ceil(words / 225)),
      summary: articleSummary(article, 140),
    };
  });
  // Quick answers: each links to its full guide only when that guide is published.
  const faqs = [
    ...homeFaqs.map(item => ({ ...item, href: bySlug.has(item.guide) ? "/article/" + encodeURIComponent(item.guide) : null })),
    contactFaq(contact),
  ];
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map(item => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
  return (
    <main>
      <JsonLd data={faqSchema} />
      <section className="hx" id="home">
        <HeroBackdrop slides={heroSlides} />
        <div className="wrap hx-inner">
          <div className="hx-copy">
            <p className="hx-kicker"><span className="hx-kicker-logo"><Image unoptimized src="/assets/ovira-logo-192.webp" alt="" width={40} height={40} sizes="40px" /></span>OVIRA · Fertility care, made personal</p>
            <h1>Fertility &amp; IVF care <br />that starts with <em className="scribbled">you.<Scribble /></em></h1>
            <p className="hx-lead">Plain-language fertility guidance on IVF, IUI, PCOS and ovulation, plus a care team you can call, WhatsApp or email when you’re ready to talk about your next step.</p>
            <div className="hx-actions">
              <a className="button button-primary" href="#request-call-back">Request a call back <span aria-hidden="true">↓</span></a>
              <a className="hx-secondary" href={contactLinks(contact).whatsapp} target="_blank" rel="nofollow noopener noreferrer">Or WhatsApp us <span aria-hidden="true">→</span></a>
            </div>
          </div>
        </div>
        {journeys.length > 0 && <nav className="wrap hx-journey" aria-labelledby="hx-journey-title">
          <h2 id="hx-journey-title" className="hx-journey-title">Where are you right now?</h2>
          <ul>
            {journeys.map((item, index) => <li key={item.href}>
              <a href={item.href}>
                <span className="hx-journey-num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <span className="hx-journey-text"><b>{item.label}</b><small>{item.note}</small></span>
                <span className="hx-journey-arrow" aria-hidden="true">→</span>
              </a>
            </li>)}
          </ul>
        </nav>}
      </section>

      <ContactRibbon contact={contact} />

      <section className="section wrap myths-preview" id="myths">
        <div className="section-intro">
          <p className="eyebrow">Myths &amp; Facts</p>
          <h2>IVF myths, <br />and <em>the facts.</em></h2>
          <p>There’s a lot of fertility advice out there. We’re here to help you find what’s helpful, what’s not, and what to ask next.</p>
          <a className="text-link" href="/myths">Browse all fertility facts <span aria-hidden="true">→</span></a>
        </div>
        <div className="myth-list">
          {myths.slice(0, 3).map((item, index) => <MythPreview key={item.id} item={item} index={index} articles={articles} />)}
          {!myths.length && <p className="empty-search">Myths &amp; Facts are being updated. Please check back soon.</p>}
        </div>
      </section>

      <section className="section section-soft has-wave blog-home">
        <Wave className="wave-top" />
        <div className="wrap">
          <div className="blog-home-head">
            <div>
              <p className="eyebrow">Blogs</p>
              <h2>Fertility &amp; IVF guides <br />worth <em>keeping.</em></h2>
            </div>
            <p className="blog-home-intro">Short, plain-language reads written to help you prepare questions for your next appointment.</p>
          </div>
          <BlogGrid items={blogItems} total={articles.length} />
          <PopularGuides articles={articles} heading="Or jump straight to a topic" />
        </div>
      </section>

      {testimonials.length > 0 && <section className="section wrap testimonials" id="testimonials">
        <div className="testimonial-heading">
          <p className="eyebrow">Testimonials</p>
          <h2>Care that stays <br />with <em>you.</em></h2>
          <p>Every journey is personal. We’re grateful to be trusted with the moments that matter.</p>
        </div>
        <div className="testimonial-quotes">
          {testimonials.map(testimonial => <article className="quote-card" key={testimonial.id}>
            <div className="quote-mark" aria-hidden="true">“</div>
            <blockquote>{testimonial.content}</blockquote>
            <div className="quote-by">
              {testimonial.profileImage ? <img className="quote-avatar" src={testimonial.profileImage} alt={"Portrait of " + testimonial.name} /> : <span className="quote-avatar" aria-hidden="true">{testimonial.name.slice(0, 1)}</span>}
              <div><b>{testimonial.name}</b>{testimonial.details && <small>{testimonial.details}</small>}</div>
            </div>
          </article>)}
        </div>
      </section>}

      <section className="section about-section" id="about">
        <div className="wrap about-grid">
          <div className="about-visual">
            <IVFCycle />
          </div>
          <div className="about-copy">
            <p className="eyebrow">A better kind of care</p>
            <h2>Fertility information <br />with <em>a human touch.</em></h2>
            <p>We believe fertility conversations should begin with listening, clear explanations, and respect. Our resources aim to help you prepare questions and understand general topics.</p>
            <div className="value-list">
              <div><span>01</span><p><b>Compassion first</b><small>Your questions and feelings belong in the room.</small></p></div>
              <div><span>02</span><p><b>Clear information</b><small>Plain-language explanations of common topics.</small></p></div>
              <div><span>03</span><p><b>One step at a time</b><small>Use each resource to prepare for your next conversation.</small></p></div>
            </div>
            <a className="button button-outline" href="/contact">Ask the care team a question <span aria-hidden="true">→</span></a>
            {wellbeingArticle && <p><a className="text-link" href={"/article/" + encodeURIComponent(wellbeingArticle.slug || wellbeingArticle.id)}>Read about supporting your wellbeing <span aria-hidden="true">→</span></a></p>}
          </div>
        </div>
      </section>

      <section className="mission-section">
        <div className="wrap mission-grid">
          <div><p className="eyebrow">Our vision</p><h2>A future where <br />more people can <br /><em>begin with hope.</em></h2></div>
          <div className="mission-card">
            <p className="eyebrow">Our mission</p>
            <p>To make fertility information easier to navigate through clear explanations and compassionate support.</p>
            <a href="/contact">Let’s talk about your next step <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </section>

      <section className="section faq-home" aria-labelledby="faq-title">
        <div className="wrap faq-grid">
          <div className="faq-intro">
            <p className="eyebrow">Quick answers</p>
            <h2 id="faq-title">Fertility questions, <br /><em>answered.</em></h2>
            <p>Short answers to what people ask us most. For anything about your own situation, our care team is a call or message away.</p>
            <a className="button button-primary" href="/contact">Ask the care team <span aria-hidden="true">↗</span></a>
          </div>
          <div className="faq-list">
            {faqs.map((item, index) => (
              <details className="faq-item" key={item.question} open={index === 0}>
                <summary><span>{item.question}</span><span className="faq-sign" aria-hidden="true" /></summary>
                <div className="faq-answer">
                  <p>{item.answer}</p>
                  {item.href && <a className="text-link" href={item.href}>{item.href === "/contact" ? "Go to the contact page" : "Read the full guide"} <span aria-hidden="true">→</span></a>}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="request-call-back" className="contact-section home-callback" aria-label="Request a call back">
        <div className="wrap appointment-layout">
          <div className="local-hero-copy">
            <p className="eyebrow">Greater Noida West · Delhi NCR</p>
            <h2>Talk to our care team, <br /><em>no obligation.</em></h2>
            <p className="local-lead">Leave your number and we will call you back to answer questions about IVF, IUI or fertility tests and help you book a consultation with a fertility specialist.</p>
            <ul className="gd-book-points local-points">
              <li>Call or WhatsApp {contact.phone}</li>
              <li>Help preparing questions for your consultation</li>
              <li>Serving Greater Noida West, Noida and Ghaziabad. <a href="/ivf-greater-noida-west">See how it works</a></li>
            </ul>
          </div>
          <AppointmentForm />
        </div>
      </section>

      <section className="closing-cta has-wave">
        <Wave className="wave-top" />
        <div className="wrap closing-inner">
          <div><p className="eyebrow">You don’t have to have it all figured out</p><h2>Start with a <br /><em>conversation.</em></h2><p className="closing-note">Call, WhatsApp or send a short enquiry. Our team will get back to you to talk through availability and next steps.</p></div>
          <a className="button button-light" href="/contact">Get in touch with OVIRA <span aria-hidden="true">↗</span></a>
          <Sprig className="closing-sprig" />
        </div>
      </section>
    </main>
  );
}
