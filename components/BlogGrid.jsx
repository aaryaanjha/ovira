import ResilientImage from "./ResilientImage";

// Home page blog section: three equal story cards and a fourth card that links to every blog.
// Server-rendered, so every link is crawlable. Class names use the "bg-" prefix so older
// article-card rules cannot reach them.
export default function BlogGrid({ items, total }) {
  if (!items.length) return null;
  return <ul className="bg-grid" aria-label="Latest fertility and IVF articles">
    {items.map((item, index) => <li key={item.href} className={"bg-card" + (item.image ? "" : " bg-card-plain")}>
      <a href={item.href}>
        {item.image && <span className="bg-photo"><ResilientImage src={item.image} alt="" width={800} height={450} /></span>}
        <span className="bg-chip">{item.category}</span>
        <span className="bg-bottom">
          <span className="bg-num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          <h3 className="bg-title">{item.title}</h3>
          <span className="bg-meta">
            <span className="bg-read">Read the guide <span aria-hidden="true">→</span></span>
            <span className="bg-time">{item.minutes} min read</span>
          </span>
        </span>
      </a>
    </li>)}
    <li className="bg-card bg-more">
      <a href="/ivf-blog">
        <span className="bg-more-count">{total}<small>guides</small></span>
        <span className="bg-more-text">
          <b>View more blogs</b>
          <small>Every guide on IVF, IUI, PCOS, ovulation and wellbeing, in one place</small>
        </span>
        <span className="bg-more-arrow" aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </a>
    </li>
  </ul>;
}
