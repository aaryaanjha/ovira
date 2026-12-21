import AppointmentForm from "./AppointmentForm";
import ResilientImage from "./ResilientImage";
import ReviewedBy from "./ReviewedBy";
import { contactLinks, dateLabel } from "../lib/content.mjs";
import { linkParts } from "../lib/guide-links.mjs";
import { relatedAnchor } from "../lib/seo-content.mjs";
import { ArticleCard } from "./PublicContent";

// Layout for the guide library (lib/blog-library.mjs): a direct answer first (for readers and
// answer engines), key takeaways, a table of contents, the article with contextual links to other
// guides, FAQs, sources and two ways to reach the care team, ending in the enquiry form.

export const headingId = text => String(text).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export const guideWords = article => [article.quickAnswer, article.intro, ...article.sections.flat(),
  ...(article.faqs || []).flatMap(item => [item.q, item.a])].join(" ").trim().split(/\s+/).length;

function Linked({ text, state }) {
  return linkParts(text, state).map((part, index) => typeof part === "string"
    ? part : <a key={index} className="gd-inline-link" href={part.href}>{part.text}</a>);
}

// Paragraphs that open with a short label ("Ovulation assessment: …") show the label in bold.
function Paragraph({ text, state, className }) {
  const lead = text.match(/^([^.:?!]{3,60}):\s+(.+)$/s);
  if (lead && lead[1].split(/\s+/).length <= 8) {
    return <p className={className}><strong>{lead[1]}:</strong> <Linked text={lead[2]} state={state} /></p>;
  }
  return <p className={className}><Linked text={text} state={state} /></p>;
}

// A data table after a section (success rates by age, cost checklists). Competitors rank for these
// searches with tables, and search engines can lift a well-labelled table into results.
function GuideTable({ table }) {
  return <figure className="gd-table">
    <div className="gd-table-scroll" role="region" aria-label={table.caption} tabIndex={0}>
      <table>
        <caption>{table.caption}</caption>
        <thead><tr>{table.head.map(cell => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => j === 0
          ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {table.note && <figcaption>{table.note}</figcaption>}
  </figure>;
}

const paragraphs = text => String(text || "").split(/\n{2,}|\n/).map(part => part.trim()).filter(Boolean);

function MidCta({ article, contact }) {
  const links = contactLinks(contact);
  const message = encodeURIComponent("Hello OVIRA, I read your guide \"" + article.title + "\" and would like to ask a question.");
  return <aside className="gd-midcta" aria-label="Talk to the OVIRA care team">
    <p><strong>Have a question about your own situation?</strong> Our care team can answer questions and help you book a consultation with a fertility specialist.</p>
    <div className="gd-midcta-actions">
      <a className="button button-primary" href="#book-consultation">Request a call back</a>
      <a className="gd-ghost" href={links.whatsapp + "?text=" + message} target="_blank" rel="nofollow noopener noreferrer">WhatsApp us</a>
      <a className="gd-ghost" href={links.phone}>Call {contact.phone}</a>
    </div>
  </aside>;
}

export default function GuideArticle({ article, related, guides, published, contact }) {
  const slug = article.slug || article.id;
  const state = { used: new Set(), count: 0, published, self: slug };
  const minutes = Math.max(1, Math.ceil(guideWords(article) / 225));
  const toc = [...article.sections.map(([heading]) => heading), ...(article.faqs?.length ? ["Frequently asked questions"] : [])];
  const midpoint = Math.min(2, article.sections.length - 1);
  return <main className="gd-page">
    <div className={"article-cover gd-cover tone-1" + (article.featuredImage ? " has-featured-image" : "")}>
      {!article.featuredImage && <span className="visual-shape" />}
      <ResilientImage src={article.featuredImage} alt={article.imageAlt || article.title} loading="eager" fetchPriority="high" width={1600} height={900} />
    </div>
    <article className="article-reading gd-reading">
      <nav className="article-breadcrumb" aria-label="Breadcrumb">
        <ol><li><a href="/">Home</a></li><li><a href="/ivf-blog">Fertility articles</a></li><li aria-current="page">{article.title}</li></ol>
      </nav>
      <div className="article-meta" style={{ marginTop: 25 }}>{article.category}<span />Updated <time dateTime={article.updatedAt}>{dateLabel(article.updatedAt)}</time><span />{minutes} min read</div>
      <h1>{article.title}</h1><ReviewedBy />

      <section className="gd-answer" aria-labelledby="quick-answer">
        <h2 id="quick-answer">Quick answer</h2>
        <p>{article.quickAnswer}</p>
      </section>

      {article.keyTakeaways?.length > 0 && <section className="gd-takeaways" aria-labelledby="key-takeaways">
        <h2 id="key-takeaways">Key takeaways</h2>
        <ul>{article.keyTakeaways.map(item => <li key={item}>{item}</li>)}</ul>
      </section>}

      {article.intro && paragraphs(article.intro).map((text, i) =>
        <Paragraph key={"intro" + i} text={text} state={state} className={i === 0 ? "article-intro" : "article-paragraph"} />)}

      {toc.length > 3 && <nav className="gd-toc" aria-labelledby="in-this-guide">
        <h2 id="in-this-guide">In this guide</h2>
        <ol>{toc.map(heading => <li key={heading}><a href={"#" + headingId(heading)}>{heading}</a></li>)}</ol>
      </nav>}

      {article.sections.map(([heading, body], i) => <section key={heading + i}>
        <h2 id={headingId(heading)}>{heading}</h2>
        {paragraphs(body).map((text, j) => <Paragraph key={j} text={text} state={state} className="article-paragraph" />)}
        {(article.tables || []).filter(table => table.section === i).map(table => <GuideTable key={table.caption} table={table} />)}
        {i === midpoint && <MidCta article={article} contact={contact} />}
      </section>)}

      {article.faqs?.length > 0 && <section className="gd-faq" aria-labelledby={headingId("Frequently asked questions")}>
        <h2 id={headingId("Frequently asked questions")}>Frequently asked questions</h2>
        {article.faqs.map(item => <details key={item.q}>
          <summary><h3>{item.q}</h3><span className="plus" aria-hidden="true">+</span></summary>
          <p>{item.a}</p>
        </details>)}
      </section>}

      <aside className="gd-disclaimer" aria-label="Medical disclaimer">
        <p><strong>Medical disclaimer:</strong> {article.disclaimer || "This article is for general education and does not replace consultation, diagnosis or treatment from a qualified healthcare professional."}</p>
      </aside>

      {article.references?.length > 0 && <section className="gd-sources" aria-labelledby="sources">
        <h2 id="sources">Sources and further reading</h2>
        <ul>{article.references.map(ref => <li key={ref.label}>
          {ref.url ? <a href={ref.url} target="_blank" rel="noopener noreferrer">{ref.label}</a> : ref.label}
        </li>)}</ul>
      </section>}

      {guides.length > 0 && <nav className="article-next-steps" aria-label="Related fertility guides">
        <h2>Related fertility guides</h2>
        <ul>{guides.map(item => <li key={item.id}><a href={"/article/" + encodeURIComponent(item.slug || item.id)}>{relatedAnchor(item)}</a></li>)}</ul>
      </nav>}

      <section id="book-consultation" className="gd-book" aria-labelledby="book-title">
        <div className="gd-book-intro">
          <p className="eyebrow">Next step</p>
          <h2 id="book-title">Talk to the OVIRA care team</h2>
          <p>Leave your name and number and we will call you back to answer questions and help you book a consultation with a fertility specialist. Please do not share medical details in this form.</p>
          <ul className="gd-book-points">
            <li>A call back from our care team</li>
            <li>Help preparing questions for your consultation</li>
            <li>No obligation to start treatment</li>
          </ul>
        </div>
        <AppointmentForm />
      </section>
    </article>
    {!!related.length && <section className="wrap related-section"><h2>Keep exploring</h2>
      <div className="article-grid">{related.map((item, i) => <ArticleCard key={item.id} article={item} index={i} />)}</div>
    </section>}
  </main>;
}
