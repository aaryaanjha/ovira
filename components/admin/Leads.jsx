"use client";

import { useCallback, useEffect, useState } from "react";
import {
  appointmentStatuses, closedLeadStatuses, contactKinds, dateLabel, dateTimeLabel, isoToIstInput, leadStatuses, lostReasons, notInterestedReasons,
  manualSources,
} from "../../lib/content.mjs";
import { request } from "./request";
import { ContactPanel } from "./Contact";

const query = values => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined)).toString();

export function AddEnquiry({ onAdded }) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await request("leads", "POST", { ...values, consent: values.consent === "on", allowDuplicate: values.allowDuplicate === "on" });
      setNotice("Saved as " + result.referralId + ".");
      setDuplicate(false);
      form.reset();
      onAdded?.();
    } catch (saveError) {
      setError(saveError.message);
      if (/already has an enquiry/.test(saveError.message)) setDuplicate(true);
    } finally {
      setPending(false);
    }
  }
  return <form className="admin-panel admin-editor" onSubmit={submit}>
    <h2>Add an enquiry</h2>
    <p className="admin-hint">For phone calls, walk-ins and events. Do not record medical details.</p>
    <div className="admin-editor-fields">
      <label>Full name<input name="name" required maxLength={120} /></label>
      <label>Phone number<input name="phone" type="tel" required maxLength={40} /></label>
      <label>Email (optional)<input name="email" type="email" maxLength={254} /></label>
      <label>City or area (optional)<input name="address" maxLength={250} /></label>
      <label>Came from<select name="source" required defaultValue="">{["", ...manualSources].map(value => <option key={value} value={value} disabled={!value}>{value || "Choose…"}</option>)}</select></label>
      <label>Preferred contact<select name="contact" defaultValue="Phone"><option value="Phone">Phone call</option><option>WhatsApp</option><option>Email</option></select></label>
      <label>Preferred date (optional)<input name="preferredDate" type="date" /></label>
      <label>Preferred time (optional)<input name="preferredTime" type="time" /></label>
    </div>
    <label>What they asked (optional)<textarea name="message" rows={3} maxLength={1000} /></label>
    <label className="admin-checkbox"><input type="checkbox" name="consent" required /> The person agreed to be contacted by OVIRA.</label>
    {duplicate && <label className="admin-checkbox"><input type="checkbox" name="allowDuplicate" /> Save anyway: this is a new enquiry from the same number.</label>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    <button className="admin-button primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save enquiry"}</button>
  </form>;
}

function ImportEnquiries({ onDone }) {
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (!file) return;
    setPending(true);
    setError("");
    try {
      const csv = await file.text();
      setResult(await request("leads-import", "POST", { csv, source: new FormData(event.currentTarget).get("source") }));
      onDone();
    } catch (importError) {
      setError(importError.message);
    } finally {
      setPending(false);
    }
  }
  return <form className="admin-panel admin-editor" onSubmit={submit}>
    <h2>Import enquiries from a CSV file</h2>
    <p className="admin-hint">Save the sheet as CSV. The first row must name the columns: Name and Phone are required; Email, City and Message are optional. Numbers already in the system are skipped.</p>
    <div className="admin-editor-fields">
      <label>CSV file<input type="file" accept=".csv,text/csv" required onChange={event => setFile(event.target.files?.[0] || null)} /></label>
      <label>Where they came from<select name="source" defaultValue="Event or camp">{manualSources.map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {result && <p className="admin-notice" role="status">Added {result.added}. Skipped {result.duplicates} already in the system and {result.invalid} with a missing name or invalid phone.</p>}
    <button className="admin-button primary" type="submit" disabled={!file || pending}>{pending ? "Importing…" : "Import"}</button>
  </form>;
}

function LeadDetail({ id, permissions, options, onChanged }) {
  const [lead, setLead] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    request("leads?id=" + encodeURIComponent(id)).then(data => { if (live) { setLead(data); setStatus(data.status); } })
      .catch(loadError => { if (live) setError(loadError.message); });
    return () => { live = false; };
  }, [id]);
  if (error && !lead) return <p className="admin-error" role="alert">{error}</p>;
  if (!lead) return <p role="status">Loading…</p>;

  async function act(method, resource, values, after) {
    setSaving(true);
    setError("");
    try {
      const result = await request(resource, method, values);
      if (result && result.events) { setLead(result); setStatus(result.status); }
      after?.(result);
      onChanged();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return <div className="admin-record-body">
    <ContactPanel leadId={lead.id} phone={lead.phone} onChanged={() => {
      request("leads?id=" + encodeURIComponent(lead.id)).then(data => { setLead(data); setStatus(data.status); }).catch(() => {});
      onChanged();
    }} />
    <dl className="lead-info">
      <div><dt>Reference</dt><dd>{lead.referralId}</dd></div>
      {lead.email && <div><dt>Email</dt><dd>{lead.email}</dd></div>}
      {lead.address && <div><dt>City or area</dt><dd>{lead.address}</dd></div>}
      <div><dt>Prefers</dt><dd>{lead.contact}</dd></div>
      <div><dt>Came from</dt><dd>{lead.source || "Website"}{lead.utmCampaign ? " · campaign " + lead.utmCampaign : ""}{lead.referrer ? " · via " + lead.referrer : ""}</dd></div>
      <div><dt>Preferred date and time</dt><dd>{lead.preferredDate || "Not specified"}{lead.preferredTime ? " · " + lead.preferredTime : ""}</dd></div>
      <div><dt>Received</dt><dd>{dateTimeLabel(lead.createdAt)}</dd></div>
      {lead.duplicateOf && <div><dt>Same number as</dt><dd>{lead.duplicateOf}</dd></div>}
      {lead.message && <div className="wide"><dt>Their message</dt><dd>{lead.message}</dd></div>}
      {lead.visitAt && <div className="wide"><dt>Visit</dt><dd>{[dateTimeLabel(lead.visitAt), lead.visitPlace].filter(Boolean).join(" · ")}</dd></div>}
    </dl>
    <form className="admin-lead-form" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void act("PATCH", "leads", { ...values, confirm: values.confirm === "on", id: lead.id, updatedAt: lead.updatedAt });
    }}>
      <div className="admin-editor-fields">
        <label>Lead status<select name="status" value={status} onChange={event => setStatus(event.target.value)}>
          {leadStatuses.map(value => <option key={value}>{value}</option>)}</select></label>
        {closedLeadStatuses.includes(status) && <label>Reason<select name="lostReason" defaultValue={lead.lostReason} required>
          {["", ...(status === "Closed" ? lostReasons : notInterestedReasons)].map(value => <option key={value} value={value} disabled={!value}>{value || "Choose…"}</option>)}</select></label>}
        <label>Appointment<select name="appointmentStatus" defaultValue={lead.appointmentStatus}>
          {appointmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Next follow-up (India time)<input name="followUpAt" type="datetime-local" defaultValue={isoToIstInput(lead.followUpAt)} /></label>
        {permissions.assign && options && <label>Assigned to<select name="assignedTo" defaultValue={lead.assignedTo}>
          <option value="">Nobody</option>{options.staff.map(person => <option key={person.id} value={person.id}>{person.label}{person.role === "care_executive" ? " (care executive)" : ""}</option>)}</select></label>}
      </div>
      {permissions.assign && (lead.confirmedAt ? <p className="admin-hint">Confirmed with the client on {dateTimeLabel(lead.confirmedAt)}.</p>
        : <label className="admin-checkbox"><input type="checkbox" name="confirm" /> I called the client and they confirmed. Needed before a care executive can be assigned.</label>)}
      <button className="admin-button primary" type="submit" disabled={saving}>Save changes</button>
    </form>
    <form className="admin-note-form" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = Object.fromEntries(new FormData(form));
      void act("POST", "lead-notes", { ...values, leadId: lead.id }, () => form.reset());
    }}>
      <label>Log a contact or note<select name="kind" defaultValue="call">{Object.entries(contactKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="grow">What happened<input name="text" required maxLength={2000} placeholder="Called, no answer. Try again tomorrow evening." /></label>
      <button className="admin-button quiet" type="submit" disabled={saving}>Add to history</button>
    </form>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {lead.messages?.length > 0 && <>
      <h3 className="admin-history-title">Messages to the client (not sent: no messaging service is set up)</h3>
      <ol className="admin-history">{lead.messages.map(item => <li key={item.id}><small>{item.kind} · {item.channel} · due {dateTimeLabel(item.sendAt)}</small><p>{item.body}</p></li>)}</ol>
    </>}
    <h3 className="admin-history-title">History</h3>
    <ol className="admin-history">
      {lead.events.map(item => <li key={item.id}><small>{dateTimeLabel(item.at)} · {item.username} · {contactKinds[item.kind] || (item.kind === "change" ? "Change" : item.kind === "partner" ? "Partner" : "Note")}</small><p>{item.text}</p></li>)}
      {!lead.events.length && <li><p>No contact logged yet.</p></li>}
    </ol>
    {permissions.remove && <button type="button" className="admin-button danger" disabled={saving} onClick={() => {
      if (window.confirm("Remove this person's name, phone, email and messages for good? Use this for privacy requests. This cannot be undone.")) {
        void act("DELETE", "leads", { id: lead.id });
      }
    }}>Delete personal details</button>}
  </div>;
}

export default function Leads({ permissions, focus }) {
  // `focus` opens one enquiry straight away (from the Today screen): { q: reference, id }.
  const [filters, setFilters] = useState({ q: focus?.q || "", status: "", appointmentStatus: "", from: "", to: "", assigned: "", partner: "", followUp: "", duplicates: "", sort: "newest", page: 0 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(focus?.id || "");
  const [panel, setPanel] = useState("");
  const [options, setOptions] = useState(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const set = (name, value) => setFilters(current => ({ ...current, [name]: value, page: name === "page" ? value : 0 }));

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request("leads?" + query(filters), "GET", undefined, controller.signal).then(setData)
        .catch(loadError => { if (!controller.signal.aborted) setError(loadError.message); });
    }, filters.q ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filters, revision]);

  useEffect(() => {
    if (permissions.assign || permissions.viewAll) request("staff").then(setOptions).catch(() => {});
  }, [permissions.assign, permissions.viewAll]);

  const { page, ...exportFilters } = filters;
  const lastPage = data ? Math.max(0, Math.ceil(data.total / data.pageSize) - 1) : 0;
  return <>
    {data && <div className="lead-counts" aria-label="Filter by lead status">
      {["", ...leadStatuses].map(value => <button type="button" key={value} aria-pressed={value === filters.status} data-status={value}
        onClick={() => set("status", value)}>
        <span>{value || "All"}</span><strong>{value ? data.counts[value] || 0 : Object.values(data.counts).reduce((sum, count) => sum + count, 0)}</strong>
      </button>)}
    </div>}
    <div className="admin-toolbar">
      <label className="admin-search">Search<input type="search" value={filters.q} placeholder="Name, phone, email or reference" onChange={event => set("q", event.target.value)} /></label>
      <label className="admin-filter">Appointment<select value={filters.appointmentStatus} onChange={event => set("appointmentStatus", event.target.value)}>
        <option value="">Any</option>{appointmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="admin-filter">From<input type="date" value={filters.from} onChange={event => set("from", event.target.value)} /></label>
      <label className="admin-filter">To<input type="date" value={filters.to} onChange={event => set("to", event.target.value)} /></label>
      {permissions.viewAll && <label className="admin-filter">Assigned<select value={filters.assigned} onChange={event => set("assigned", event.target.value)}>
        <option value="">Anyone</option><option value="me">Me</option><option value="none">Nobody</option>
        {options?.staff.map(person => <option key={person.id} value={person.id}>{person.label}</option>)}</select></label>}
      <label className="admin-filter">Sort<select value={filters.sort} onChange={event => set("sort", event.target.value)}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="followup">Next follow-up</option></select></label>
      <label className="admin-checkbox"><input type="checkbox" checked={filters.followUp === "due"} onChange={event => set("followUp", event.target.checked ? "due" : "")} /> Follow-ups due</label>
      <label className="admin-checkbox"><input type="checkbox" checked={filters.duplicates === "1"} onChange={event => set("duplicates", event.target.checked ? "1" : "")} /> Repeat numbers</label>
    </div>
    <div className="admin-toolbar">
      {permissions.add && <button className="admin-button primary" type="button" onClick={() => setPanel(panel === "add" ? "" : "add")}>Add enquiry</button>}
      {permissions.import && <button className="admin-button quiet" type="button" onClick={() => setPanel(panel === "import" ? "" : "import")}>Import CSV</button>}
      {permissions.export && <a className="admin-button quiet" href={"/api/admin/leads-export?" + query(exportFilters)}
        onClick={event => { if (!window.confirm("Download these enquiries? The download is logged and the owner is alerted.")) event.preventDefault(); }}>Export CSV</a>}
      {permissions.export && <a className="admin-button quiet" href={"/api/admin/leads-ads-export?" + query(exportFilters)}
        title="Click IDs and times only, for Google Ads > Goals > Conversions > Uploads">Google Ads conversions</a>}
    </div>
    {panel === "add" && <AddEnquiry onAdded={refresh} />}
    {panel === "import" && <ImportEnquiries onDone={refresh} />}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {!data && !error && <div className="admin-panel" role="status">Loading enquiries…</div>}
    {data && <div className="admin-list">
      {data.items.map(lead => <details className="admin-record" key={lead.id} open={open === lead.id}
        onToggle={event => { if (event.currentTarget.open) setOpen(lead.id); else if (open === lead.id) setOpen(""); }}>
        <summary>
          <span className="admin-record-name"><strong>{lead.name}</strong>
            <small>{lead.referralId} · {lead.phone} · {lead.source || "Website"}{lead.duplicateOf ? " · repeat number" : ""}</small></span>
          <span className="admin-record-date">{dateLabel(lead.createdAt)}{lead.followUpAt ? <small className={lead.followUpAt < new Date().toISOString() ? "overdue" : ""}>Follow up {dateTimeLabel(lead.followUpAt)}</small> : null}</span>
          <span className="admin-tag" data-status={lead.status}>{lead.status}</span>
          <span className="admin-tag" data-status={lead.appointmentStatus}>{lead.appointmentStatus}</span>
        </summary>
        {open === lead.id && <LeadDetail id={lead.id} permissions={permissions} options={options} onChanged={refresh} />}
      </details>)}
      {!data.items.length && <p className="admin-panel">{data.total || Object.keys(data.counts).length ? "No enquiries match these filters." : "New enquiries will appear here."}</p>}
    </div>}
    {data && lastPage > 0 && <div className="admin-pagination">
      <button type="button" className="admin-button quiet" disabled={filters.page === 0} onClick={() => set("page", filters.page - 1)}>Previous</button>
      <span>Page {filters.page + 1} of {lastPage + 1} · {data.total} enquiries</span>
      <button type="button" className="admin-button quiet" disabled={filters.page >= lastPage} onClick={() => set("page", filters.page + 1)}>Next</button>
    </div>}
  </>;
}
