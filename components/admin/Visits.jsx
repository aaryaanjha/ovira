"use client";

import { useState } from "react";
import { istDay } from "../../lib/content.mjs";
import { Loading, useResource } from "./People";

const key = date => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
// Google Maps shows the travel time and distance from where the person is.
const directions = place => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(place);

function Month({ visits, onOpenLead }) {
  const [today] = useState(() => istDay(Date.now()));
  const [month, setMonth] = useState(0);
  const [day, setDay] = useState(today);
  const [year, now] = today.split("-").map(Number);
  const first = new Date(year, now - 1 + month, 1), length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const booked = new Set(visits.map(item => item.day));
  const cells = [...Array((first.getDay() + 6) % 7).fill(null), ...Array.from({ length }, (_, index) => new Date(first.getFullYear(), first.getMonth(), index + 1))];
  const chosen = visits.filter(item => item.day === day);
  return <div className="visits">
    <section className="admin-panel" aria-label="Month">
      <div className="visits-bar">
        <button type="button" className="admin-button quiet" aria-label="Month before" onClick={() => setMonth(value => value - 1)}>‹</button>
        <strong>{first.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>
        <button type="button" className="admin-button quiet" aria-label="Next month" onClick={() => setMonth(value => value + 1)}>›</button>
      </div>
      <div className="visits-grid">
        {["M", "T", "W", "T", "F", "S", "S"].map((name, index) => <span key={index}>{name}</span>)}
        {cells.map((date, index) => date ? <button type="button" key={key(date)} data-booked={booked.has(key(date)) || undefined} data-today={key(date) === today || undefined}
          aria-pressed={key(date) === day} aria-label={key(date) + (booked.has(key(date)) ? ", visit booked" : "")} onClick={() => setDay(key(date))}>{date.getDate()}</button> : <i key={"empty" + index} />)}
      </div>
    </section>
    <section className="visits-day" aria-label="Visits on this day">
      {chosen.map(item => <article key={item.id} className="admin-panel">
        <h2>{item.name}</h2>
        <p>{item.when}{item.executive ? " · " + item.executive : ""}</p>
        {item.place && <p>{item.place}</p>}
        <div className="visits-actions">
          <button type="button" className="admin-button quiet" onClick={() => onOpenLead({ q: item.ref, id: item.id })}>Open record</button>
          {item.place && <a className="admin-button quiet" href={directions(item.place)} target="_blank" rel="noopener noreferrer">Travel time and map ↗</a>}
        </div>
      </article>)}
      {!chosen.length && <p className="admin-panel">No visit is booked for this day.</p>}
    </section>
  </div>;
}

// Booked visits on a month. Days with a visit are red.
export default function Visits({ onOpenLead }) {
  const state = useResource("appointments");
  return <Loading state={state} label="visits">{data => <Month visits={data} onOpenLead={onOpenLead} />}</Loading>;
}
