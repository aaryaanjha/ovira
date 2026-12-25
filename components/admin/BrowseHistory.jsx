"use client";

import { useState } from "react";
import { dateTimeLabel } from "../../lib/content.mjs";
import { Loading, useResource } from "./People";

// Pages opened from the search bar on company tablets and phones. Only the owner sees this.
export default function BrowseHistory() {
  const [person, setPerson] = useState("");
  const state = useResource("browse-history" + (person ? "?person=" + encodeURIComponent(person) : ""));
  return <Loading state={state} label="history">{data => <section className="admin-panel">
    <p className="admin-hint">Pages opened from the search bar on company devices, kept for 90 days. Staff cannot clear this list.</p>
    <label className="admin-filter">Person<select value={person} onChange={event => setPerson(event.target.value)}>
      <option value="">Everyone</option>{data.people.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <ol className="admin-history">
      {data.pages.map((page, index) => <li key={index}><small>{dateTimeLabel(page.at)} · {page.person}</small>
        <p><a href={page.url} target="_blank" rel="noopener noreferrer">{page.title || page.url}</a></p></li>)}
      {!data.pages.length && <li><p>Nothing has been searched yet.</p></li>}
    </ol>
  </section>}</Loading>;
}
