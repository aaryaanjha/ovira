"use client";

import { useEffect, useRef, useState } from "react";
import { istDay } from "../lib/content.mjs";
import { leadSource } from "./leadSource";

// Short by design: only name, phone and consent are needed. Everything else sits behind
// "Add a preferred time or a note", because each extra visible field costs enquiries.
export default function AppointmentForm({ title = "Request a call back", intro = "Leave your name and number. Our care team will call you back, answer your questions and help you book a consultation.", askArea = false, submitLabel = "Request a call back" }) {
  const [method, setMethod] = useState("Phone");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const id = useRef("");
  const saving = useRef(false);
  // Pages are cached, so today's date is worked out in the browser (India time), not at build time.
  const [dateRange, setDateRange] = useState({});
  useEffect(() => {
    const now = Date.now();
    setDateRange({ min: istDay(now), max: istDay(now + 365 * 86400000) });
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (saving.current || status === "success") return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const nextErrors = {};
    if (!values.name.trim()) nextErrors.name = "Please enter your name.";
    if (!/^\+?[\d ().-]+$/.test(values.phone) || !/^\d{10,15}$/.test(values.phone.replace(/\D/g, ""))) nextErrors.phone = "Please enter a valid phone number.";
    if ((values.email || method === "Email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) nextErrors.email = "Please enter a valid email address.";
    if (values.preferredDate && Number.isNaN(Date.parse(values.preferredDate + "T00:00:00Z"))) nextErrors.preferredDate = "Please choose a valid date.";
    else if (values.preferredDate && dateRange.min && (values.preferredDate < dateRange.min || values.preferredDate > dateRange.max)) nextErrors.preferredDate = "Please choose a date between today and one year from now.";
    if (!values.consent) nextErrors.consent = "Please agree to the Terms and Privacy Policy to continue.";
    setErrors(nextErrors);
    setError("");
    if (Object.keys(nextErrors).length) {
      const first = form.elements.namedItem(Object.keys(nextErrors)[0]);
      const more = first.closest("details");
      if (more) more.open = true;
      first.focus();
      return;
    }
    saving.current = true;
    setStatus("pending");
    try {
      id.current ||= crypto.randomUUID();
      const response = await fetch("/api/appointments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, ...leadSource(), consent: Boolean(values.consent), id: id.current }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || "We could not send your request. Please try again or call us directly.");
      setStatus("success");
      // Counted by our own analytics as an enquiry (no form contents are included).
      window.dispatchEvent(new CustomEvent("ovira:lead", { detail: { form: "appointment" } }));
      form.reset();
      setMethod("Phone");
    } catch (error) {
      setStatus("");
      setError(error.message === "Failed to fetch" ? "Please check your connection and try again." : error.message);
    } finally {
      saving.current = false;
    }
  }

  function field(name, label, attrs) {
    return <label className={"field" + (errors[name] ? " invalid" : "")}>{label} {attrs.required ? <span className="required">*</span> : <span className="optional">Optional</span>}
      <input name={name} {...attrs} aria-invalid={Boolean(errors[name])} aria-describedby={name + "-error"} />
      <span id={name + "-error"} className="field-error" aria-live="polite">{errors[name]}</span>
    </label>;
  }

  // Shown straight away where the area matters (home visits), otherwise with the optional details.
  const area = <label className="field full-field">Area <span className="optional">Optional</span><input name="address" autoComplete="address-level2" maxLength={250} placeholder="For example Greater Noida West, Noida, Ghaziabad" /></label>;

  return <form id="appointment-form" className="appointment-form" method="post" action="/api/appointments" noValidate onSubmit={submit}
    onChange={event => { const name = event.target.name; if (errors[name]) setErrors(current => ({ ...current, [name]: undefined })); }}>
    <div className="form-heading"><span className="eyebrow">Talk to our care team</span><h2>{title}</h2>
      <p>{intro}</p></div>
    <fieldset className="appointment-fields" disabled={status === "pending" || status === "success"}>
      <div className="form-grid">
        {field("name", "Full name", { autoComplete: "name", required: true, maxLength: 120, placeholder: "Your full name" })}
        {field("phone", "Phone number", { type: "tel", inputMode: "tel", autoComplete: "tel", required: true, maxLength: 40, placeholder: "+91 00000 00000" })}
        {askArea && area}
      </div>
      <details className="form-more">
        <summary>Add a preferred time or a note <span className="optional">Optional</span></summary>
        <div className="form-grid">
        {!askArea && area}
        {field("email", "Email address", { type: "email", autoComplete: "email", required: method === "Email", maxLength: 254, placeholder: "you@example.com" })}
        <label className="field">Preferred contact <span className="optional">Optional</span>
          <select name="contact" value={method} onChange={event => setMethod(event.target.value)}>
            <option value="Phone">Phone call</option><option>WhatsApp</option><option>Email</option>
          </select>
        </label>
        <label className="field">Preferred appointment date <span className="optional">Optional</span>
          <input name="preferredDate" type="date" min={dateRange.min} max={dateRange.max} aria-invalid={Boolean(errors.preferredDate)} aria-describedby="preferredDate-error" />
          <span id="preferredDate-error" className="field-error" aria-live="polite">{errors.preferredDate}</span>
        </label>
        <label className="field">Preferred time <span className="optional">Optional</span>
          <input name="preferredTime" type="time" />
        </label>
        <label className="field full-field">Anything you’d like us to know? <span className="optional">Optional</span>
          <textarea name="message" rows={3} maxLength={1000} placeholder="Share a question or let us know a good time to call." aria-describedby="message-note" />
          <small id="message-note">Please leave out medical information.</small>
        </label>
        </div>
      </details>
      <div className="form-trap" aria-hidden="true"><label>Leave this empty<input name="hp_nickname" tabIndex={-1} autoComplete="new-password" /></label></div>
      <label className="consent"><input type="checkbox" name="consent" required aria-invalid={Boolean(errors.consent)} aria-describedby="consent-error" />
        <span>I agree to the <a href="/terms">Terms &amp; Conditions</a> and <a href="/privacy">Privacy Policy</a>.</span>
      </label>
      <p id="consent-error" className="consent-error" aria-live="polite">{errors.consent}</p>
      <button type="submit" className="button button-primary submit-button">{status === "pending" ? "Sending…" : status === "success" ? "Request received ✓" : submitLabel + " ↗"}</button>
    </fieldset>
    <div id="form-status" className={"form-status " + (status === "success" ? "success" : error ? "form-failure" : "")} role="status" aria-live="polite">
      {status === "success" ? "Thank you. We have your request and our care team will call you soon. If it is urgent, call or WhatsApp us directly." : error}
    </div>
  </form>;
}
