"use client";

import { useState } from "react";
import { cleanPlace as clean } from "../lib/place-search.mjs";

// "Do you help in my village?" Answers for any town, village or PIN code without a page per place:
// known towns resolve to their district; anything else asks which district it is in. Nothing typed
// here is sent anywhere (no analytics), and the call-back button only copies the place into the
// form's optional "City or area" field on this page.

// `data` comes from the server as props (lib/locations.mjs finderData), so the browser gets only
// the search keys, never the district descriptions.
function lookup(query, data) {
  const text = clean(query);
  if (!text) return null;
  const pin = text.replace(/\s/g, "");
  if (/^\d{6}$/.test(pin)) return { kind: data.pins.includes(pin.slice(0, 3)) ? "pin" : "far", place: pin };
  if (/^\d+$/.test(pin)) return { kind: "badpin" };
  const rows = data.places;
  const match = rows.find(([key]) => key === text)
    || (text.length >= 3 && rows.find(([key]) => key.startsWith(text)))
    || (text.length >= 4 && rows.find(([key]) => key.includes(text)))
    || (text.length >= 4 && rows.find(([key]) => key.split(" ").includes(text) || text.split(" ").includes(key)));
  return match ? { kind: "town", place: match[1], districtName: match[2], state: match[3] } : { kind: "unknown", place: query.trim() };
}

function fillForm(place) {
  const field = document.querySelector("#book-consultation [name=address], #appointment-form [name=address]");
  if (field && !field.value.trim()) field.value = place;
  // The area field sits in the form's optional "more details" section; open it so the visitor sees it.
  const more = field?.closest("details");
  if (more) more.open = true;
  const target = document.getElementById("book-consultation") || field?.form;
  target?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  field?.form?.elements?.namedItem("name")?.focus({ preventScroll: true });
}

export default function AreaFinder({ data }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);

  function check(event) {
    event.preventDefault();
    setResult(lookup(query, data));
  }

  function chooseDistrict([name, state]) {
    setResult({ kind: "chosen", place: result.place, districtName: name, state });
  }

  const yes = place => <div className="finder-yes">
    <p>{place}</p>
    <button type="button" className="button button-primary" onClick={() => fillForm(result.place || "")}>Request a call back</button>
  </div>;

  return <div className="area-finder">
    <form onSubmit={check} role="search" aria-label="Check if OVIRA helps in your area">
      <label htmlFor="area-finder-input">Check your town, village or PIN code</label>
      <div className="finder-row">
        <input id="area-finder-input" value={query} onChange={event => setQuery(event.target.value)} autoComplete="address-level2"
          placeholder="For example Khurja, Patla or 203131" maxLength={60} />
        <button type="submit" className="button">Check</button>
      </div>
    </form>
    <div className="finder-result" aria-live="polite">
      {result?.kind === "town" && yes(`Yes. ${result.place} is in ${result.districtName}, ${result.state}, and our care team helps couples there. Most support starts by phone or WhatsApp.`)}
      {result?.kind === "chosen" && yes(`Yes. Our care team helps couples across ${result.districtName}, ${result.state}, including ${result.place}. Most support starts by phone or WhatsApp.`)}
      {result?.kind === "pin" && yes(`Yes. PIN code ${result.place} is in the region our care team covers. Most support starts by phone or WhatsApp.`)}
      {result?.kind === "far" && <p>PIN code {result.place} looks outside Delhi NCR and nearby Haryana and western UP. You are still welcome to call or WhatsApp us, and we will tell you honestly whether we can help.</p>}
      {result?.kind === "badpin" && <p>Please enter a 6-digit PIN code, or the name of your town or village.</p>}
      {result?.kind === "unknown" && <div className="finder-unknown">
        <p>We do not have “{result.place}” on our short list, but we take enquiries from every town and village in these districts. Which district is it in?</p>
        <div className="finder-districts">{data.districts.map(district =>
          <button type="button" key={district[0]} onClick={() => chooseDistrict(district)}>{district[0]}</button>)}</div>
        <p className="finder-hint">Not sure? Try your PIN code, or just call us.</p>
      </div>}
    </div>
  </div>;
}
