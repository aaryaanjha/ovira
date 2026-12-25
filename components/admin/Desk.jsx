"use client";

import { useState } from "react";
import { dateTimeLabel } from "../../lib/content.mjs";
import { AlertSwitch } from "./Alerts";
import { Loading, useResource } from "./People";
import { request } from "./request";

const stages = [["call", "To call"], ["later", "Call later"], ["assign", "Confirmed, to assign"], ["field", "With care executives"], ["check", "To check"]];
const empty = {
  call: "No enquiry is waiting for a call.", later: "Nobody asked to be called later.",
  assign: "Every confirmed client has a care executive.", field: "No client is with a care executive yet.", check: "No report from a care executive is waiting to be checked.",
};
const results = [["confirmed", "Confirmed"], ["later", "Call later"], ["no-answer", "No answer"], ["not-interested", "Not interested"]];

function waited(since) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(since)) / 60000));
  return minutes < 60 ? minutes + " min" : minutes < 1440 ? Math.floor(minutes / 60) + " h" : Math.floor(minutes / 1440) + (minutes < 2880 ? " day" : " days");
}

function Executives({ people, value, onChange }) {
  if (!people.length) return <p className="admin-hint">There is no care executive yet. The owner adds one under Staff.</p>;
  return <fieldset className="desk-choices">
    <legend>Care executive</legend>
    {people.map(person => <label key={person.id} className="desk-choice">
      <input type="radio" name="assignedTo" value={person.id} checked={value === person.id} onChange={() => onChange(person.id)} />
      <span><strong>{person.name}</strong><small>{person.open} {person.open === 1 ? "client" : "clients"} · {person.onShift ? "on shift" : "not on shift"}{person.hasSim ? "" : " · no SIM number saved"}</small></span>
    </label>)}
  </fieldset>;
}

// The feedback call or message after a care executive's report.
function Check({ lead, onDone }) {
  const [verified, setVerified] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError("");
    try {
      const saved = await request("desk", "POST", { ...values, verified, id: lead.id, updatedAt: lead.updatedAt });
      onDone(saved.verified ? lead.name + " is checked and verified." : lead.name + " goes back to the care executive.");
    } catch (saveError) { setError(saveError.message); setSaving(false); }
  }
  return <form className="desk-form" onSubmit={event => void submit(event)}>
    <p className="admin-hint">Call or message the client and ask about the care executive’s latest report, shown in the history below.</p>
    <fieldset className="desk-results"><legend>Does the client agree with it?</legend>
      {[["yes", "Yes, verified"], ["no", "No"]].map(([value, label]) => <label key={value} className="desk-result">
        <input type="radio" name="answer" required checked={verified === value} onChange={() => setVerified(value)} /><span>{label}</span></label>)}
    </fieldset>
    <label>Checked by<select name="method" defaultValue="call"><option value="call">Feedback call</option><option value="message">Message</option></select></label>
    <label>{verified === "no" ? "What the client said (goes to the care executive)" : "Note (no medical details)"}<textarea name="note" rows={2} maxLength={1000} required={verified === "no"} /></label>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <button type="submit" className="admin-button primary" disabled={saving || !verified}>{saving ? "Saving…" : "Save the check"}</button>
  </form>;
}

function DeskLead({ id, stage, executives, lostReasons, onDone, onOpenLead, onClose }) {
  const state = useResource("desk?id=" + encodeURIComponent(id));
  const [result, setResult] = useState(stage === "assign" ? "confirmed" : "");
  const [assignedTo, setAssignedTo] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const confirmed = stage === "assign";

  async function submit(event, lead) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError("");
    try {
      const saved = await request("desk", "POST", { ...values, result, assignedTo: result === "confirmed" ? assignedTo : "", id: lead.id, updatedAt: lead.updatedAt });
      const person = executives.find(item => item.id === assignedTo)?.name;
      onDone(saved.assigned ? lead.name + " is now with " + person + ". " + person + " and the client are being told."
        : result === "confirmed" ? lead.name + " is confirmed. Choose a care executive next." : "Saved for " + lead.name + ".");
    } catch (saveError) { setError(saveError.message); setSaving(false); }
  }

  return <section className="admin-panel desk-lead" aria-label="Enquiry">
    <button type="button" className="admin-button quiet desk-close" onClick={onClose}>Back to the list</button>
    <Loading state={state} label="enquiry">{lead => <>
      <header><h2>{lead.name}</h2><p className="admin-hint">{lead.referralId} · came in {dateTimeLabel(lead.createdAt)}</p></header>
      <div className="desk-reach">
        {lead.number ? <a className="admin-button primary desk-number" href={"tel:" + lead.number.replace(/[^+\d]/g, "")}>Call {lead.number}</a>
          : <strong>{lead.phone}</strong>}
        <button type="button" className="admin-button quiet" onClick={() => onOpenLead({ q: lead.referralId, id: lead.id })}>Full record</button>
      </div>
      <dl className="lead-info">
        <div><dt>Prefers</dt><dd>{lead.contact}</dd></div>
        {lead.email && <div><dt>Email</dt><dd>{lead.email}</dd></div>}
        {lead.address && <div><dt>City or area</dt><dd>{lead.address}</dd></div>}
        {(lead.preferredDate || lead.preferredTime) && <div><dt>Asked for</dt><dd>{[lead.preferredDate, lead.preferredTime].filter(Boolean).join(" · ")}</dd></div>}
        {lead.duplicateOf && <div><dt>Same number as</dt><dd>{lead.duplicateOf}</dd></div>}
        {lead.message && <div className="wide"><dt>Their message</dt><dd>{lead.message}</dd></div>}
      </dl>
      {stage === "check" && <Check lead={lead} onDone={onDone} />}
      {stage !== "field" && stage !== "check" && <form className="desk-form" onSubmit={event => void submit(event, lead)}>
        {!confirmed && <fieldset className="desk-results">
          <legend>How did the call go?</legend>
          {results.map(([value, label]) => <label key={value} className="desk-result">
            <input type="radio" name="outcome" checked={result === value} onChange={() => setResult(value)} /><span>{label}</span></label>)}
        </fieldset>}
        {result === "confirmed" && <Executives people={executives} value={assignedTo} onChange={setAssignedTo} />}
        {result === "not-interested" && <label>Reason<select name="lostReason" required defaultValue="">
          <option value="" disabled>Choose…</option>{lostReasons.map(value => <option key={value}>{value}</option>)}</select></label>}
        {["confirmed", "later", "no-answer"].includes(result) && <label>{result === "confirmed" ? "Agreed visit or call (optional)" : result === "later" ? "Call again at" : "Try again at (in 2 hours if empty)"}
          <input type="datetime-local" name="followUpAt" required={result === "later"} /></label>}
        {result && <label>{result === "confirmed" ? "Note for the care executive (no medical details)" : "Note (no medical details)"}<textarea name="note" rows={2} maxLength={1000} /></label>}
        {error && <p className="admin-error" role="alert">{error}</p>}
        {result && <button type="submit" className="admin-button primary" disabled={saving || (confirmed && !assignedTo)}>
          {saving ? "Saving…" : result !== "confirmed" ? "Save" : assignedTo ? (confirmed ? "Assign to " : "Confirm and assign to ") + executives.find(item => item.id === assignedTo)?.name : confirmed ? "Choose a care executive" : "Confirm, assign later"}</button>}
      </form>}
      <h3 className="admin-history-title">History</h3>
      <ol className="admin-history">
        {lead.events.slice(0, 12).map(item => <li key={item.id}><small>{dateTimeLabel(item.at)} · {item.username}</small><p>{item.text}</p></li>)}
        {!lead.events.length && <li><p>Nobody has called yet.</p></li>}
      </ol>
    </>}</Loading>
  </section>;
}

// The office team's working screen: a new enquiry is called, confirmed and given to a care executive.
export default function Desk({ path, waiting, onOpenLead }) {
  const [stage, setStage] = useState("call");
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState("");
  const [notice, setNotice] = useState("");
  // `waiting` changes when the alert check finds a new enquiry, so the list follows by itself.
  const state = useResource("desk?stage=" + stage, revision + ":" + waiting);
  const show = key => { setStage(key); setOpen(""); };
  return <>
    <AlertSwitch path={path} />
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    <Loading state={state} label="enquiries">{data => <>
      <div className="desk-stages" role="group" aria-label="Step">
        {stages.map(([key, label]) => <button type="button" key={key} aria-pressed={stage === key} onClick={() => { setNotice(""); show(key); }}><span>{label}</span><strong>{data.counts[key]}</strong></button>)}
      </div>
      <div className={"desk" + (open ? " open" : "")}>
        <div className="desk-list">
          {data.items.map(item => <button type="button" key={item.id} className="admin-panel desk-row" aria-current={open === item.id ? "true" : undefined} onClick={() => { setNotice(""); setOpen(item.id); }}>
            <span><strong>{item.name}</strong><small>{[item.referralId, item.address, "prefers " + item.contact.toLowerCase()].filter(Boolean).join(" · ")}</small></span>
            <small className="desk-when">{data.stage === "field" ? <>{item.executive}<br />{item.assignSeenAt ? "Opened" : "Not opened yet"}</>
              : data.stage === "check" ? <>{item.executive}<br />{waited(item.reportedAt)} ago</>
              : data.stage === "later" ? dateTimeLabel(item.followUpAt) : "Waiting " + waited(item.createdAt)}</small>
          </button>)}
          {!data.items.length && <p className="admin-panel">{empty[data.stage]}</p>}
        </div>
        {open ? <DeskLead key={open} id={open} stage={data.stage} executives={data.executives} lostReasons={data.lostReasons} onOpenLead={onOpenLead} onClose={() => setOpen("")}
          onDone={message => { setNotice(message); setOpen(""); setRevision(value => value + 1); }} />
          : <p className="admin-panel desk-hint">Choose an enquiry to see the number and save the result of your call.</p>}
      </div>
    </>}</Loading>
  </>;
}
