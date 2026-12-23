"use client";

import { useCallback, useEffect, useState } from "react";
import { dateTimeLabel } from "../../lib/content.mjs";
import { request } from "./request";

const outcomes = ["Interested", "Call back", "Booked", "Not interested", "No answer"];
const minutes = seconds => seconds ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "";
const callWords = { ringing: "Ringing", completed: "Connected", busy: "Busy", "no-answer": "Not answered", failed: "Failed", canceled: "Cancelled" };

// WhatsApp wants the number with its country code; Indian numbers are often saved without one.
function whatsappLink(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) digits = "91" + digits;
  if (digits.length === 11 && digits.startsWith("0")) digits = "91" + digits.slice(1);
  return "https://wa.me/" + digits;
}

// The hidden number, plus "Show number" for people allowed to see it. Each reveal is logged.
export function MaskedNumber({ leadId, phone, canReveal }) {
  const [full, setFull] = useState("");
  const [error, setError] = useState("");
  if (!phone) return null;
  if (full) return <span className="contact-number">
    <strong>{full}</strong>
    <a className="admin-button quiet" href={"tel:" + full.replace(/[^+\d]/g, "")}>Dial directly</a>
    <a className="admin-button quiet" href={whatsappLink(full)} target="_blank" rel="noopener noreferrer">Personal WhatsApp</a>
  </span>;
  return <span className="contact-number">
    <strong aria-label={"Phone number hidden: " + phone}>{phone}</strong>
    {canReveal && <button type="button" className="admin-button quiet" onClick={async () => {
      setError("");
      try { setFull((await request("reveal-phone", "POST", { id: leadId })).phone); } catch (revealError) { setError(revealError.message); }
    }}>Show number</button>}
    {error && <small className="admin-error" role="alert">{error}</small>}
  </span>;
}

// Masked Call and WhatsApp for one lead: call history with results and recordings, and the chat.
export function ContactPanel({ leadId, phone, canReveal, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const load = useCallback(() => request("lead-contact?id=" + encodeURIComponent(leadId)).then(setData)
    .catch(loadError => setError(loadError.message)), [leadId]);
  useEffect(() => { void load(); }, [load]);

  async function act(resource, method, values, message) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request(resource, method, values);
      if (result?.leadId) setData(result); else await load();
      setNotice(result?.message || message || "");
      onChanged?.();
      return true;
    } catch (actError) {
      setError(actError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const call = data?.call, whatsapp = data?.whatsapp;
  const pending = data?.calls.find(item => item.direction === "out" && !item.outcome);
  return <section className="contact-panel" aria-label="Contact this person">
    <div className="admin-contact-actions">
      <MaskedNumber leadId={leadId} phone={phone} canReveal={canReveal} />
      {call?.allowed && <button type="button" className="admin-button primary" disabled={busy || !call.ready}
        title={call.ready ? "Rings your work phone first, then the patient" : "Masked calling is not set up yet"}
        onClick={() => void act("calls", "POST", { leadId })}>Call</button>}
      {whatsapp?.allowed && <button type="button" className="admin-button quiet" disabled={!whatsapp.ready && !whatsapp.canRead}
        aria-expanded={chatOpen} onClick={() => setChatOpen(value => !value)}>WhatsApp</button>}
    </div>
    {call?.allowed && <p className="admin-hint">
      {!call.ready ? "Masked calling is not set up yet. The owner adds it in Calling & WhatsApp."
        : !call.hasWorkPhone ? "Your work phone is not saved, so a masked call cannot ring you. Ask the owner to add it."
        : "The patient sees only the Ovira number " + (call.virtualNumber || "(none set)") + ". Your own number stays private."}
    </p>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}

    {pending && <form className="admin-note-form contact-outcome" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void act("calls", "PATCH", { ...values, id: pending.id }, "Call result saved.");
    }}>
      <label>How did the call go?<select name="outcome" required defaultValue="">
        <option value="" disabled>Choose…</option>{outcomes.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="grow">Note (optional, no medical details)<input name="note" maxLength={1000} /></label>
      <button type="submit" className="admin-button primary" disabled={busy}>Save result</button>
    </form>}

    {chatOpen && whatsapp && <div className="contact-chat">
      <h3>WhatsApp from the Ovira number{whatsapp.displayNumber ? " " + whatsapp.displayNumber : ""}</h3>
      {!whatsapp.ready && <p className="admin-hint">WhatsApp is not set up yet. The owner adds it in Calling & WhatsApp.</p>}
      {whatsapp.canRead ? <ol className="contact-messages">
        {data.messages.map(message => <li key={message.id} className={message.direction === "in" ? "in" : "out"}>
          <p>{message.body}</p>
          <small>{message.direction === "in" ? "Patient" : message.username} · {dateTimeLabel(message.at)}{message.direction === "out" ? " · " + message.status : ""}</small>
        </li>)}
        {!data.messages.length && <li className="empty"><p>No messages yet.</p></li>}
      </ol> : <p className="admin-hint">This chat belongs to the person this enquiry is assigned to.</p>}
      {whatsapp.ready && (whatsapp.windowOpen ? <form className="admin-note-form" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (await act("whatsapp", "POST", { leadId, text: new FormData(form).get("text") }, "Sent.")) form.reset();
      }}>
        <label className="grow">Message<textarea name="text" rows={2} required maxLength={2000} /></label>
        <button type="submit" className="admin-button primary" disabled={busy}>Send</button>
      </form> : <div className="admin-post-actions">
        <p className="admin-hint">WhatsApp only allows an approved template until the patient replies (and for 24 hours after each reply).</p>
        <button type="button" className="admin-button primary" disabled={busy || !whatsapp.templateName}
          onClick={() => void act("whatsapp", "POST", { leadId, template: true }, "Template sent. You can chat freely once they reply.")}>
          {whatsapp.templateName ? "Send the opening template" : "No template saved yet"}</button>
      </div>)}
    </div>}

    {data?.written.length > 0 && <details className="contact-calls">
      <summary>SMS and email ({data.written.length})</summary>
      <ol className="contact-messages">
        {data.written.map(item => <li key={item.id} className={item.direction === "in" ? "in" : "out"}>
          <p>{item.subject && <><strong>{item.subject}</strong><br /></>}<span style={{ whiteSpace: "pre-wrap" }}>{item.body}</span></p>
          <small>{item.channel === "sms" ? "SMS" : "Email"} · {item.direction === "in" ? "Client" : item.username} · {dateTimeLabel(item.at)} · {item.status}</small>
        </li>)}
      </ol>
    </details>}

    {data?.calls.length > 0 && <details className="contact-calls">
      <summary>Calls ({data.calls.length})</summary>
      <ul>
        {data.calls.map(item => <li key={item.id}>
          <span>{item.direction === "in" ? "Patient called back" : "Call by " + item.username} · {dateTimeLabel(item.startedAt)}</span>
          <span>{callWords[item.status] || item.status}{item.durationSec ? " · " + minutes(item.durationSec) : ""}{item.outcome ? " · " + item.outcome : ""}</span>
          {item.hasRecording && <audio controls preload="none" src={"/api/admin/recording?id=" + encodeURIComponent(item.id)} />}
          {item.canDeleteRecording && <button type="button" className="admin-button danger" disabled={busy} onClick={() => {
            if (window.confirm("Delete this recording for good? This cannot be undone.")) void act("recordings", "DELETE", { id: item.id }, "Recording deleted.");
          }}>Delete recording</button>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
