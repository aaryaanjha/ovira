"use client";

import { useState } from "react";
import { dateLabel, dateTimeLabel } from "../../lib/content.mjs";
import { can, roleLabels } from "../../lib/roles.mjs";
import { request } from "./request";
import { Loading, useResource } from "./People";

const typeLabels = { blogs: "Blog", myths: "Myth", testimonials: "Testimonial" };

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function Stat({ label, value, onClick }) {
  return <button type="button" className="admin-panel admin-metric" onClick={onClick} disabled={!onClick}><span>{label}</span><strong>{value}</strong></button>;
}

function TaskCard({ task, canTake, canCall, canWhatsApp, onAction, onCall, onOpen }) {
  const [busy, setBusy] = useState(false);
  async function act(action) {
    setBusy(true);
    try { await onAction(task.id, action); } finally { setBusy(false); }
  }
  async function call() {
    setBusy(true);
    try { await onCall(task.id); } finally { setBusy(false); }
  }
  return <article className="admin-panel today-task" data-reason={task.reason}>
    <div className="today-task-head">
      <div className="admin-record-name"><strong>{task.name}</strong>
        <small>{task.referralId} · prefers {task.contact || "a call"}{task.preferredDate ? " · wants " + task.preferredDate + (task.preferredTime ? " " + task.preferredTime : "") : ""}</small></div>
      <span className="admin-tag today-reason">{task.reason}</span>
    </div>
    <p className="today-task-meta">{task.phone && <span className="contact-number"><strong>{task.phone}</strong> · </span>}{task.followUpAt ? "Follow up " + dateTimeLabel(task.followUpAt) : "Came in " + dateLabel(task.createdAt)}
      {!task.assignedTo && " · not assigned yet"}</p>
    <div className="today-actions">
      {canCall && <button type="button" className="admin-button primary" disabled={busy} onClick={() => void call()}>Call</button>}
      {canWhatsApp && <button type="button" className="admin-button quiet" onClick={() => onOpen(task)}>WhatsApp</button>}
      <button type="button" className="admin-button quiet" disabled={busy} onClick={() => void act("called")}>I called</button>
      <button type="button" className="admin-button quiet" disabled={busy} onClick={() => void act("whatsapp")}>I messaged</button>
      <button type="button" className="admin-button quiet" disabled={busy} onClick={() => void act("tomorrow")}>Tomorrow</button>
      <button type="button" className="admin-button quiet" disabled={busy} onClick={() => void act("next-week")}>Next week</button>
      {canTake && !task.assignedTo && <button type="button" className="admin-button quiet" disabled={busy} onClick={() => void act("take")}>Assign to me</button>}
      <button type="button" className="admin-button quiet" onClick={() => onOpen(task)}>Open</button>
    </div>
  </article>;
}

export default function Today({ user, onNavigate, onOpenLead }) {
  const [revision, setRevision] = useState(0);
  const state = useResource("today", revision);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function action(id, kind) {
    setError("");
    setNotice("");
    try {
      await request("today", "POST", { id, action: kind });
      setNotice(kind === "tomorrow" ? "Follow-up set for tomorrow, 10 am." : kind === "next-week" ? "Follow-up set for next week, 10 am."
        : kind === "take" ? "Assigned to you." : "Saved to the enquiry's history.");
      setRevision(value => value + 1);
    } catch (actionError) { setError(actionError.message); }
  }
  // Masked call: the provider rings this person's work phone, then the patient.
  async function call(id) {
    setError("");
    setNotice("");
    try {
      const result = await request("calls", "POST", { leadId: id });
      setNotice(result.message + " Open the enquiry afterwards to save how it went.");
      setRevision(value => value + 1);
    } catch (callError) { setError(callError.message); }
  }

  return <>
    <p className="today-hello">{greeting()}, {user.name || user.username}. <small>{roleLabels[user.role]} · {dateLabel(new Date().toISOString())}</small></p>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    <Loading state={state} label="your day">{data => <>
      <div className="admin-metrics">
        {data.tasks && <Stat label="To do now" value={data.tasks.length} />}
        {data.doneToday !== undefined && <Stat label="Enquiries you worked on today" value={data.doneToday} />}
        {data.unassigned && <Stat label="Not assigned to anyone" value={data.unassigned.open} onClick={() => onNavigate("leads")} />}
        {data.addedToday !== undefined && <Stat label="Enquiries you added today" value={data.addedToday} onClick={() => onNavigate("add")} />}
        {data.content && <Stat label="Drafts and items in review" value={data.content.length} />}
        {data.referrals && <>
          <Stat label="New referrals to accept" value={data.referrals.Sent || 0} onClick={() => onNavigate("partner")} />
          <Stat label="Accepted" value={(data.referrals.Accepted || 0) + (data.referrals.Contacted || 0)} onClick={() => onNavigate("partner")} />
          <Stat label="Consulted or in treatment" value={(data.referrals.Consulted || 0) + (data.referrals["Treatment started"] || 0)} onClick={() => onNavigate("partner")} />
        </>}
      </div>

      {data.tasks && <section className="today-section">
        <h2>{user.role === "employee" ? "Your calls for today" : "Needs someone today"}</h2>
        {data.tasks.length ? data.tasks.map(task => <TaskCard key={task.id} task={task} canTake={Boolean(data.team)}
          canCall={can(user, "calls.make")} canWhatsApp={can(user, "whatsapp.send")} onCall={call}
          onAction={action} onOpen={item => onOpenLead({ q: item.referralId, id: item.id })} />)
          : <p className="admin-panel">You're all caught up. New enquiries and due follow-ups will show up here.</p>}
      </section>}

      {data.whatsappUnread?.length > 0 && <section className="admin-panel today-section">
        <h2>WhatsApp replies waiting</h2>
        <div className="admin-activity-group">
          {data.whatsappUnread.map(item => <button type="button" className="admin-activity-item" key={item.id}
            onClick={() => onOpenLead({ q: item.referralId, id: item.id })}>
            <span>{item.name} · {item.referralId}</span><small>{dateTimeLabel(item.at)}</small>
          </button>)}
        </div>
      </section>}

      {data.team && <section className="admin-panel admin-report today-section">
        <h2>Team workload</h2>
        <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Open</th><th scope="col">Not contacted</th><th scope="col">Overdue follow-ups</th></tr></thead>
          <tbody>
            {data.team.map(person => <tr key={person.id}><td>{person.name} <small>{roleLabels[person.role]}</small></td>
              <td>{person.open}</td><td>{person.untouched}</td><td className={person.overdue ? "overdue" : ""}>{person.overdue}</td></tr>)}
            <tr><td><em>Not assigned</em></td><td>{data.unassigned.open}</td><td>{data.unassigned.untouched}</td>
              <td className={data.unassigned.overdue ? "overdue" : ""}>{data.unassigned.overdue}</td></tr>
          </tbody>
        </table></div>
        {Object.keys(data.partnerReferrals || {}).length > 0 && <p className="admin-hint">Partner referrals: {Object.entries(data.partnerReferrals)
          .map(([status, count]) => count + " " + status.toLowerCase()).join(" · ")}</p>}
      </section>}

      {data.content && data.content.length > 0 && <section className="admin-panel today-section">
        <h2>{user.role === "data_entry" ? "Your drafts and what's waiting for review" : "Content waiting for review"}</h2>
        <div className="admin-activity-group">
          {data.content.map(item => <button type="button" className="admin-activity-item" key={item.type + item.id} onClick={() => onNavigate(item.type)}>
            <span>{typeLabels[item.type]}: {item.label}</span><small>{item.status} · {dateLabel(item.updatedAt)}</small>
          </button>)}
        </div>
      </section>}

      {data.scheduled && data.scheduled.length > 0 && <section className="admin-panel today-section">
        <h2>Scheduled to publish</h2>
        <div className="admin-activity-group">
          {data.scheduled.map(item => <button type="button" className="admin-activity-item" key={item.id} onClick={() => onNavigate("blogs")}>
            <span>{item.title}</span><small>{dateTimeLabel(item.publishedAt)}</small>
          </button>)}
        </div>
      </section>}

      {user.role === "data_entry" && <div className="admin-post-actions">
        <button type="button" className="admin-button primary" onClick={() => onNavigate("add")}>Add an enquiry</button>
        <button type="button" className="admin-button quiet" onClick={() => onNavigate("blogs")}>Write a blog</button>
      </div>}
      {data.referrals && <div className="admin-post-actions">
        <button type="button" className="admin-button primary" onClick={() => onNavigate("partner")}>Open my referrals</button>
      </div>}
    </>}</Loading>
  </>;
}
