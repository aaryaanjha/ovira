"use client";

import { useEffect, useRef, useState } from "react";
import { ArticleCard } from "./PublicContent";

const PAGE_SIZE = 12;

export default function Journal({ articles }) {
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const listTop = useRef(null);
  const categories = [...new Set(articles.map(article => article.category))];
  const matches = articles.map((article, index) => ({ article, index })).filter(({ article }) =>
    (!category || article.category === category) &&
    [article.title, article.description, article.category, ...(article.keywords || [])].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  );
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages);

  // A new filter or search always starts again from the first page.
  useEffect(() => setPage(1), [category, query]);

  const goTo = next => {
    setPage(next);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    listTop.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return <section className="wrap blog-listing">
    <div className="blog-tools">
      <label className="search-field"><span aria-hidden="true">⌕</span><input id="article-search" type="search" placeholder="Search articles" aria-label="Search articles" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className="category-filters" role="group" aria-label="Filter articles by category">
        {["", ...categories].map(value => <button className={"filter-chip" + (category === value ? " active" : "")}
          key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}>{value || "All"}</button>)}
      </div>
    </div>
    <div className="journal-list-top" ref={listTop}>
      <h2 className="journal-list-heading">Fertility and IVF articles</h2>
      {matches.length > 0 && <p className="journal-count" role="status">
        Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, matches.length)} of {matches.length}
      </p>}
    </div>
    {/* Every matching article stays in the page (other pages are only hidden), so all links remain crawlable. */}
    <div className="article-grid article-grid-list">{matches.map(({ article, index }, position) =>
      <div key={article.id} className="journal-item" hidden={Math.floor(position / PAGE_SIZE) + 1 !== current}>
        <ArticleCard article={article} index={index} />
      </div>)}
    </div>
    <p className="empty-search" role="status" hidden={matches.length > 0}>No articles match your search. Try another phrase.</p>
    {pages > 1 && <nav className="journal-pages" aria-label="Article pages">
      <button type="button" className="journal-page journal-step" disabled={current === 1} onClick={() => goTo(current - 1)}>
        <span aria-hidden="true">←</span> Previous
      </button>
      <ol>
        {Array.from({ length: pages }, (_, index) => index + 1).map(number => <li key={number}>
          <button type="button" className={"journal-page" + (number === current ? " is-current" : "")}
            aria-label={"Page " + number} aria-current={number === current ? "page" : undefined} onClick={() => goTo(number)}>{number}</button>
        </li>)}
      </ol>
      <button type="button" className="journal-page journal-step" disabled={current === pages} onClick={() => goTo(current + 1)}>
        Next <span aria-hidden="true">→</span>
      </button>
    </nav>}
  </section>;
}
