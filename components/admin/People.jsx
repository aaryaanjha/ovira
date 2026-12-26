"use client";

import { useEffect, useState } from "react";
import { dateLabel, dateTimeLabel, istDay, partnerStatuses } from "../../lib/content.mjs";
import { assignableRoles, leadStaffRoles, roleAccess, roleLabels } from "../../lib/roles.mjs";
import { request } from "./request";
import { ContactPanel } from "./Contact";

// Loads one admin API resource and reloads it when `revision` changes.
export function useResource(path, revision = 0) {
  const [state, setState] = useState({ data: undefined, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    request(path, "GET", undefined, controller.signal).then(data => setState({ data, error: "" }))
      .catch(error => { if (!controller.signal.aborted) setState({ data: null, error: error.message }); });
    return () => controller.abort();
  }, [path, revision]);
  return state;
}

export function Loading({ state, label, children }) {
  if (state.error) return <p className="admin-error" role="alert">{state.error}</p>;
  if (state.data === undefined) return <div className="admin-panel" role="status">Loading {label}…</div>;
  return children(state.data);
}

function Metric({ label, value, onClick }) {
  return <button type="button" className="admin-panel admin-metric" onClick={onClick} disabled={!onClick}><span>{label}</span><strong>{value}</strong></button>;
}

function Chart({ title, items }) {
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = istDay(Date.now() - (13 - index) * 86400000);
    return { day, count: items.find(item => item.day === day)?.count || 0 };
  });
  const max = Math.max(1, ...days.map(item => item.count));
  return <section className="admin-panel admin-chart">
    <h2>{title}</h2>
    <svg viewBox="0 0 420 150" role="img" aria-label={title}>
      <line x1="20" x2="410" y1="126" y2="126" />
      {days.map((item, index) => {
        const height = item.count / max * 100;
        return <rect key={item.day} x={24 + index * 27} y={126 - height} width="17" height={height || 2} rx="4">
          <title>{item.day}: {item.count}</title>
        </rect>;
      })}
    </svg>
    <div className="admin-chart-labels"><span>{days[0].day.slice(5)}</span><span>{days[6].day.slice(5)}</span><span>{days[13].day.slice(5)}</span></div>
  </section>;
}

export function Overview({ data, onNavigate }) {
  const summary = data.summary;
  return <>
    <div className="admin-metrics">
      <Metric label="Total enquiries" value={summary.totalLeads} onClick={() => onNavigate("leads")} />
      <Metric label="New, not contacted" value={summary.newLeads} onClick={() => onNavigate("leads")} />
      <Metric label="Follow-ups due today" value={summary.followUpsDue} onClick={() => onNavigate("leads")} />
      <Metric label="Appointments to confirm" value={summary.appointmentsPending} onClick={() => onNavigate("leads")} />
    </div>
    {data.awaitingReview > 0 && <p className="admin-notice" role="status">{data.awaitingReview} content item{data.awaitingReview === 1 ? " is" : "s are"} waiting for review in Blogs, Myths & Facts or Testimonials.</p>}
    <div className="admin-chart-grid">
      <Chart title="Enquiries received · last 14 days (India time)" items={data.leadsByDay} />
      <section className="admin-panel admin-status-chart">
        <h2>Lead status</h2>
        {data.leadStatuses.length ? data.leadStatuses.map(item => <div className="admin-status-row" key={item.status}>
          <span>{item.status}</span><div className="admin-status-track"><span style={{ width: (item.count / Math.max(1, summary.totalLeads) * 100) + "%" }} /></div><strong>{item.count}</strong>
        </div>) : <p>No enquiries yet.</p>}
      </section>
    </div>
    <section className="admin-panel admin-recent">
      <div className="admin-editor-top"><h2>Latest enquiries</h2></div>
      <div className="admin-activity-group">
        {data.recentLeads.length ? data.recentLeads.map(item => <button type="button" className="admin-activity-item" key={item.id} onClick={() => onNavigate("leads")}>
          <span>{item.name} · {item.referralId}</span><small>{dateLabel(item.createdAt)} · {item.status}</small>
        </button>) : <p>No enquiries yet.</p>}
      </div>
      {data.recentBlogs.length > 0 && <div className="admin-activity-group">
        <h3>Recently published blogs</h3>
        {data.recentBlogs.map(item => <button type="button" className="admin-activity-item" key={item.id} onClick={() => onNavigate("blogs")}>
          <span>{item.title}</span><small>{dateLabel(item.updatedAt)}</small>
        </button>)}
      </div>}
    </section>
  </>;
}

function ReportTable({ title, rows, columns }) {
  return <section className="admin-panel admin-report">
    <h2>{title}</h2>
    {rows.length ? <div className="admin-table-wrap"><table>
      <thead><tr>{columns.map(([label]) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.name}>{columns.map(([label, key]) => <td key={label}>{typeof key === "function" ? key(row) : row[key]}</td>)}</tr>)}</tbody>
    </table></div> : <p>No data for this period.</p>}
  </section>;
}

const hours = value => value === null ? "—" : value < 1 ? Math.round(value * 60) + " min" : value + " h";
const funnel = [["Name", "name"], ["Enquiries", "leads"], ["Converted", "converted"], ["Rate", row => row.rate + "%"], ["Avg. time to first contact", row => hours(row.avgHoursToContact)]];

export function Reports() {
  const [days, setDays] = useState(30);
  const state = useResource("reports?days=" + days);
  return <>
    <div className="admin-toolbar">
      <label className="admin-filter">Period<select value={days} onChange={event => setDays(Number(event.target.value))}>
        <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option><option value={0}>All time</option></select></label>
      <p className="admin-hint">Converted means an appointment was booked, confirmed or completed.</p>
    </div>
    <Loading state={state} label="reports">{data => <>
      <div className="admin-metrics">
        <Metric label="Enquiries" value={data.overall.leads} />
        <Metric label="Converted" value={data.overall.converted} />
        <Metric label="Conversion rate" value={data.overall.rate + "%"} />
        <Metric label="Avg. time to first contact" value={hours(data.overall.avgHoursToContact)} />
      </div>
      <ReportTable title="By staff member" rows={data.byStaff} columns={funnel} />
      <ReportTable title="By page or source" rows={data.bySource} columns={funnel} />
      <ReportTable title="By campaign" rows={data.byCampaign} columns={funnel} />
      <ReportTable title="Why enquiries were closed" rows={data.lostReasons} columns={[["Reason", "name"], ["Enquiries", "count"]]} />
    </>}</Loading>
  </>;
}

// The number, WhatsApp number and mailbox one person uses with clients. Nobody shares them.
function OwnChannels({ person = {}, role }) {
  return <fieldset className="own-channels wide">
    <legend>Their own number, WhatsApp and email</legend>
    <div className="admin-editor-fields">
      <label>{role === "care_executive" ? "Mobile number (SIM in their company phone)" : "Mobile number"}<input name="workPhone" type="tel" defaultValue={person.workPhone} maxLength={40} placeholder="+91 98765 43210" />
        <small>{role === "care_executive" ? "Calls and SMS use this SIM. Clients see it and can call it." : "When this number calls a company phone, the phone shows the person's name."}</small></label>
      <label>WhatsApp number<input name="waNumber" type="tel" defaultValue={person.waNumber} maxLength={40} placeholder="+91 98765 43210" />
        <small>Can be the same as the mobile number, but it cannot be used in the normal WhatsApp app at the same time.</small></label>
      <label>WhatsApp phone number ID<input name="waNumberId" defaultValue={person.waNumberId} maxLength={40} inputMode="numeric" autoComplete="off" />
        <small>Add the number in Meta → WhatsApp Manager and copy its ID from there.</small></label>
      <label>Email address<input name="mailAddress" type="email" defaultValue={person.mailAddress} maxLength={254} placeholder="yash@ovirascience.com" autoComplete="off" />
        <small>Their own Titan mailbox.</small></label>
      <label>Email password<input name="mailPassword" type="password" maxLength={200} autoComplete="new-password" placeholder={person.hasMailPassword ? "Saved. Leave blank to keep it." : "Titan password or app password"} />
        <small>Kept on the server and never shown again.</small></label>
    </div>
    <p className="admin-hint">Without their own WhatsApp number or email, their messages go out from the office ones in WhatsApp & email.</p>
  </fieldset>;
}

export function Users({ me, onOpenAccess }) {
  const [revision, setRevision] = useState(0);
  const state = useResource("users", revision);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [role, setRole] = useState("backend");
  const [historyFor, setHistoryFor] = useState("");

  async function call(method, values, message) {
    setError("");
    setNotice("");
    try {
      const result = await request("users", method, values);
      setNotice(message);
      setRevision(value => value + 1);
      return result || true;
    } catch (callError) {
      setError(callError.message);
      return false;
    }
  }
  async function reassign(from, to) {
    setError("");
    try {
      const result = await request("leads-reassign", "POST", { from, to });
      setNotice(result.moved + " open enquiries moved.");
      setRevision(value => value + 1);
    } catch (callError) { setError(callError.message); }
  }

  if (historyFor) return <WorkHistory key={historyFor} id={historyFor} onClose={() => setHistoryFor("")} />;
  return <>
    <div className="admin-toolbar">
      <p>Create each person's login here: choose their role, set their password and give them their own number, WhatsApp and email. Never share your own login.
        Then choose exactly what each person can open with <strong>Set access</strong>, in <strong>Access by person</strong>.</p>
      <button className="admin-button primary" type="button" onClick={() => setCreating(value => !value)}>{creating ? "Close" : "Add a person"}</button>
    </div>
    {creating && <form className="admin-panel admin-editor" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = Object.fromEntries(new FormData(form));
      const created = await call("POST", values, "Account created. Share the password with them privately. Only you can change it later.");
      if (created) {
        form.reset();
        setCreating(false);
        // Straight on to choosing what this person can open.
        if (me.role === "owner" && created.id && onOpenAccess) onOpenAccess(created.id);
      }
    }}>
      <h2>Add a person</h2>
      <div className="admin-editor-fields">
        <label>Full name<input name="name" required maxLength={100} /></label>
        <label>Username<input name="username" required maxLength={64} autoComplete="off" placeholder="e.g. priya or priya@clinic.com" /></label>
        <label>Role<select name="role" value={role} onChange={event => setRole(event.target.value)}>
          {assignableRoles.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></label>
        <p className="admin-hint wide"><strong>{roleLabels[role]} can use:</strong> {roleAccess[role]}</p>
        {role === "partner" && <label>Clinic or organisation<input name="organization" required maxLength={120} /></label>}
        {role !== "partner" && <label className="admin-checkbox wide"><input type="checkbox" name="analyticsAccess" /> Can open website analytics (visitors, sources, clicks) at /analytics</label>}
        <label>Password<input name="password" type="text" required minLength={10} autoComplete="new-password" /><small>At least 10 characters with letters and numbers.</small></label>
        {role !== "partner" && <OwnChannels role={role} />}
      </div>
      <button className="admin-button primary" type="submit">Create account</button>
    </form>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    <Loading state={state} label="accounts">{users => <div className="admin-list">
      {users.map(person => <details className="admin-record" key={person.id + person.active + person.role + person.analyticsAccess}>
        <summary>
          <span className="admin-record-name"><strong>{person.name || person.username}</strong><small>{person.username}{person.organization ? " · " + person.organization : ""}{person.workPhone ? " · " + person.workPhone : ""}{person.mailAddress ? " · " + person.mailAddress : ""}</small></span>
          <span className="admin-record-date">{person.lastLoginAt ? "Last sign-in " + dateTimeLabel(person.lastLoginAt) : "Never signed in"}</span>
          <span className="admin-tag">{roleLabels[person.role]}{person.analyticsAccess ? " + analytics" : ""}</span>
          <span className="admin-tag" data-status={person.active ? "Active" : "Disabled"}>{person.active ? "Active" : "Disabled"}</span>
        </summary>
        <div className="admin-record-body">
          {person.envManaged ? <><p>This is the owner account. Its password lives in Vercel (ADMIN_PASSWORD_HASH) and cannot be changed or disabled here.</p>
            {me.role === "owner" && <form className="admin-editor-fields" onSubmit={event => {
              event.preventDefault();
              void call("PATCH", { ...Object.fromEntries(new FormData(event.currentTarget)), id: person.id }, "Saved.");
            }}>
              <OwnChannels person={person} role="owner" />
              <button type="submit" className="admin-button primary">Save</button>
            </form>}
            <button type="button" className="admin-button quiet" onClick={() => setHistoryFor(person.id)}>Open work history</button></> : <>
            <p>{person.openLeads} open enquiries · two-step login {person.totpEnabled ? "on" : "off"}</p>
            <button type="button" className="admin-button primary" onClick={() => setHistoryFor(person.id)}>Open work history</button>
            <form className="admin-editor-fields" onSubmit={event => {
              event.preventDefault();
              void call("PATCH", { ...Object.fromEntries(new FormData(event.currentTarget)), id: person.id }, "Saved.");
            }}>
              <label>Full name<input name="name" defaultValue={person.name} required maxLength={100} /></label>
              <label>Role<select name="role" defaultValue={person.role}>{[...assignableRoles, ...(assignableRoles.includes(person.role) ? [] : [person.role])].map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></label>
              <label>Organisation (optional)<input name="organization" defaultValue={person.organization} maxLength={120} /></label>
              {person.role !== "partner" && <OwnChannels person={person} role={person.role} />}
              <button className="admin-button primary" type="submit">Save</button>
            </form>
            {me.role === "owner" && onOpenAccess && <p className="admin-access-summary">
              <span>Access: {roleLabels[person.role]} role{Object.keys(person.overrides || {}).length ? " + " + Object.keys(person.overrides).length + " switches set just for " + (person.name || person.username) : ""}.</span>
              <button type="button" className="admin-button primary" onClick={() => onOpenAccess(person.id)}>Set access</button></p>}
            <div className="admin-post-actions">
              <button type="button" className={"admin-button " + (person.active ? "danger" : "quiet")} onClick={() =>
                void call("PATCH", { id: person.id, active: !person.active }, person.active ? "Disabled and signed out everywhere." : "Enabled.")}>
                {person.active ? "Disable and sign out" : "Enable"}</button>
              <button type="button" className="admin-button danger" disabled={person.openLeads > 0} onClick={() => {
                if (window.confirm("Remove " + (person.name || person.username) + " for good? They are signed out and can never sign in with this account again. Past records keep their name.")) void call("POST", { action: "remove", id: person.id }, "Removed.");
              }}>Remove</button>
              {person.totpEnabled && <button type="button" className="admin-button quiet" onClick={() => void call("PATCH", { id: person.id, resetTotp: true }, "Two-step login reset.")}>Reset two-step login</button>}
            </div>
            <form className="admin-note-form" onSubmit={event => {
              event.preventDefault();
              const form = event.currentTarget;
              void call("POST", { action: "reset-password", id: person.id, password: new FormData(form).get("password") }, "Password changed. They are signed out and must use the new password.").then(ok => ok && form.reset());
            }}>
              <label className="grow">New password<input name="password" type="text" required minLength={10} autoComplete="new-password" /></label>
              <button type="submit" className="admin-button quiet">Set password</button>
            </form>
            {person.openLeads > 0 && <p className="admin-hint">To remove this person, first move their open enquiries.</p>}
            {person.openLeads > 0 && person.role !== "partner" && <form className="admin-note-form" onSubmit={event => {
              event.preventDefault();
              void reassign(person.id, new FormData(event.currentTarget).get("to"));
            }}>
              <label className="grow">Move their open enquiries to<select name="to" defaultValue="">
                <option value="">Nobody (unassigned)</option>
                {users.filter(other => other.id !== person.id && other.active && leadStaffRoles.includes(other.role))
                  .map(other => <option key={other.id} value={other.id}>{other.name || other.username}</option>)}
              </select></label>
              <button type="submit" className="admin-button quiet">Move enquiries</button>
            </form>}
          </>}
        </div>
      </details>)}
      {users.length <= 1 && <p className="admin-panel">Only your owner account exists. Add your team above.</p>}
    </div>}</Loading>
    <p className="admin-hint">Signed in as {me.username}.</p>
  </>;
}

const actionLabels = {
  login: "Signed in", "login.failed": "Failed sign-in", logout: "Signed out", "leads.list": "Viewed enquiry list", "lead.view": "Opened enquiry",
  "lead.update": "Changed enquiry", "lead.add": "Added enquiry", "leads.export": "Exported enquiries", "leads.import": "Imported enquiries",
  "lead.delete": "Deleted personal details", "leads.retention": "Cleared old enquiries", "leads.reassign": "Moved enquiries",
  "contact.update": "Changed public contact details", "user.create": "Created account", "user.update": "Changed account",
  "user.password_reset": "Reset a password", denied: "Was refused (no permission)", "partner.list": "Partner viewed referrals",
  "partner.update": "Partner updated referral", "settings.update": "Changed settings", "user.history": "Opened a work history",
  "leads.today": "Opened Today list", "account.password": "Changed own password", "blog.create": "Created blog", "blog.update": "Edited blog",
  "myth.create": "Created myth", "myth.update": "Edited myth", "testimonial.create": "Created testimonial", "testimonial.update": "Edited testimonial",
  "lead.reveal_phone": "Revealed a full phone number", "call.start": "Started a call", "call.unknown": "An unknown number called a company phone", "sms.unknown": "An unknown number sent an SMS to a company phone", "call.recording": "Played a call recording", "shift.recording": "Played shift audio", "shift.recording_delete": "Deleted shift audio", "phone.mic": "Recording on a company phone",
  "whatsapp.send": "Sent a WhatsApp message", "mail.send": "Sent an email", "sms.send": "Wrote an SMS", "permissions.role": "Changed role permissions", "permissions.user": "Changed a person's permissions",
  "banner.create": "Created banner", "banner.update": "Edited banner", "social.create": "Added social link", "social.update": "Edited social link",
};

// The owner's view of one person's work: 30-day totals and every action they took.
export function WorkHistory({ id, onClose }) {
  const [page, setPage] = useState(0);
  const state = useResource("work-history?" + new URLSearchParams({ id, page: String(page) }).toString());
  return <section className="admin-panel admin-history" aria-label="Work history">
    <Loading state={state} label="work history">{data => {
      const t = data.last30;
      const stats = data.person.role === "partner"
        ? [["Referrals received", t.referrals], ["Accepted", t.accepted], ["Updates sent", t.partnerUpdates], ["Sign-ins", t.signIns]]
        : [["Calls logged", t.calls], ["WhatsApp messages", t.whatsapp], ["Emails", t.emails], ["Notes", t.notes], ["Enquiry changes", t.changes],
          ["Open enquiries now", t.assignedOpen], ["Appointments booked", t.converted], ["Content edits", t.content], ["Sign-ins", t.signIns]];
      return <>
        <div className="admin-editor-top">
          <h2>Work history: {data.person.name || data.person.username} <small>{roleLabels[data.person.role]}{data.person.organization ? " · " + data.person.organization : ""}</small></h2>
          <button type="button" className="admin-button quiet" onClick={onClose}>Close</button>
        </div>
        <p className="admin-hint">Last 30 days{data.person.lastLoginAt ? " · last sign-in " + dateTimeLabel(data.person.lastLoginAt) : " · never signed in"}</p>
        <div className="admin-metrics history-stats">{stats.map(([label, value]) => <div className="admin-panel admin-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
        <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">When (India time)</th><th scope="col">What</th><th scope="col">Item</th><th scope="col">Details</th></tr></thead>
          <tbody>{data.items.map(item => <tr key={item.id}><td>{dateTimeLabel(item.at)}</td><td>{actionLabels[item.action] || item.action}</td>
            <td>{item.target}</td><td className="detail">{item.action === "login" ? "" : item.detail}</td></tr>)}</tbody>
        </table></div>
        {!data.items.length && <p>No activity yet.</p>}
        <div className="admin-pagination">
          <button type="button" className="admin-button quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
          <span>{data.total} entries</span>
          <button type="button" className="admin-button quiet" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      </>;
    }}</Loading>
  </section>;
}

export function AuditLog() {
  const [filters, setFilters] = useState({ page: 0, user: "", action: "" });
  const state = useResource("audit?" + new URLSearchParams(filters).toString());
  return <>
    <div className="admin-toolbar">
      <label className="admin-search">Person (username)<input value={filters.user} onChange={event => setFilters({ ...filters, user: event.target.value.trim().toLowerCase(), page: 0 })} /></label>
      <label className="admin-filter">Show<select value={filters.action} onChange={event => setFilters({ ...filters, action: event.target.value, page: 0 })}>
        <option value="">Everything</option><option value="login">Sign-ins</option><option value="leads.export">Exports</option>
        <option value="lead">Enquiry views and changes</option><option value="contact">Contact detail changes</option>
        <option value="user">Account changes</option><option value="permissions">Permission changes</option>
        <option value="call">Calls</option><option value="whatsapp">WhatsApp</option><option value="denied">Refused actions</option>
      </select></label>
    </div>
    <Loading state={state} label="activity">{data => <>
      <div className="admin-table-wrap"><table className="admin-panel">
        <thead><tr><th scope="col">When (India time)</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Item</th><th scope="col">Details</th></tr></thead>
        <tbody>{data.items.map(item => <tr key={item.id} className={["leads.export", "contact.update", "denied", "login.failed", "lead.reveal_phone", "permissions.role", "permissions.user"].includes(item.action) ? "flag" : ""}>
          <td>{dateTimeLabel(item.at)}</td><td>{item.username}{item.role ? " (" + (roleLabels[item.role] || item.role) + ")" : ""}</td>
          <td>{actionLabels[item.action] || item.action}</td><td>{item.target}</td><td className="detail">{item.action === "login" ? "" : item.detail}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="admin-pagination">
        <button type="button" className="admin-button quiet" disabled={filters.page === 0} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Newer</button>
        <span>{data.total} entries</span>
        <button type="button" className="admin-button quiet" disabled={(filters.page + 1) * data.pageSize >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Older</button>
      </div>
    </>}</Loading>
  </>;
}

function SetupCheck({ items }) {
  const problems = items.filter(item => !item.ok);
  return <section className={"admin-setup " + (problems.length ? "has-problems" : "all-good")} aria-labelledby="setup-title">
    <h2 id="setup-title">{problems.length ? "Setup needs attention" : "Setup check: everything is connected"}</h2>
    <ul>
      {items.map(item => <li key={item.key} className={item.ok ? "ok" : "problem"}>
        <span aria-hidden="true">{item.ok ? "✓" : "✕"}</span>
        <div><strong>{item.label}: {item.title}</strong>{item.detail && <small>{item.detail}</small>}{item.fix && <p>{item.fix}</p>}</div>
      </li>)}
    </ul>
  </section>;
}

export function Settings() {
  const [revision, setRevision] = useState(0);
  const state = useResource("settings", revision);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return <Loading state={state} label="settings">{data => <>
    <SetupCheck items={data.setup} />
    <section className="admin-panel admin-editor">
      <h2>Assigning new enquiries</h2>
      <label className="admin-checkbox"><input type="checkbox" defaultChecked={data.autoAssign} onChange={async event => {
        setError("");
        try { await request("settings", "PATCH", { autoAssign: event.target.checked }); setMessage("Saved."); setRevision(value => value + 1); }
        catch (saveError) { setError(saveError.message); }
      }} /> Give each new enquiry to the active employee with the fewest open enquiries. Care executives only get clients the office has confirmed.</label>
    </section>
    <section className="admin-panel admin-editor">
      <h2>Email alerts</h2>
      <p>{data.alerts ? "On. You are emailed about new enquiries, exports, contact-detail changes and new-device sign-ins. Alerts never include a person's name or phone number."
        : "Off. Connect the Titan mailbox under WhatsApp & email to get emails about new enquiries, exports, contact-detail changes and new-device sign-ins."}</p>
    </section>
    <form className="admin-panel admin-editor" onSubmit={async event => {
      event.preventDefault();
      const months = new FormData(event.currentTarget).get("months");
      if (!window.confirm("Remove personal details from every closed enquiry older than " + months + " months? This cannot be undone.")) return;
      setError("");
      try { const result = await request("leads-retention", "POST", { months }); setMessage(result.cleared + " old enquiries cleared."); }
      catch (saveError) { setError(saveError.message); }
    }}>
      <h2>Privacy clean-up</h2>
      <p>Removes names, phone numbers, emails and messages from closed or not-interested enquiries. Counts in reports stay.</p>
      <label>Older than (months)<input name="months" type="number" min="6" max="120" defaultValue="24" /></label>
      <button className="admin-button danger" type="submit">Clear old enquiries</button>
    </form>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {message && <p className="admin-notice" role="status">{message}</p>}
  </>}</Loading>;
}

export function Account({ user }) {
  const [revision, setRevision] = useState(0);
  const state = useResource("account", revision);
  const [totp, setTotp] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function act(values, success) {
    setError("");
    setMessage("");
    try {
      const result = await request("account", "POST", values);
      setMessage(success);
      setRevision(value => value + 1);
      return result;
    } catch (actError) {
      setError(actError.message);
      return null;
    }
  }
  return <>
    <section className="admin-panel admin-editor">
      <h2>Your details</h2>
      <dl className="lead-info"><div><dt>Username</dt><dd>{user.username}</dd></div><div><dt>Role</dt><dd>{roleLabels[user.role]}</dd></div>
        {user.organization && <div><dt>Organisation</dt><dd>{user.organization}</dd></div>}</dl>
    </section>
    {user.envManaged ? <section className="admin-panel"><h2>Password</h2><p>The owner password is set in Vercel as ADMIN_PASSWORD_HASH. Create a new hash with <code>npm run admin:password</code>, update it in Vercel and redeploy.</p></section>
      : <section className="admin-panel"><h2>Password</h2><p>Your password is set by the owner. If you forget it or need a new one, ask the owner.</p></section>}
    {<section className="admin-panel admin-editor">
      <h2>Two-step login</h2>
      {user.totpEnabled ? <form className="admin-note-form" onSubmit={async event => {
        event.preventDefault();
        if (await act({ action: "totp-disable", password: new FormData(event.currentTarget).get("password") }, "Two-step login turned off.")) window.location.reload();
      }}>
        <p>On. You enter a code from your authenticator app each time you sign in.</p>
        <label className="grow">Password to turn it off<input name="password" type="password" required /></label>
        <button className="admin-button danger" type="submit">Turn off</button>
      </form> : totp ? <form className="admin-editor" onSubmit={async event => {
        event.preventDefault();
        if (await act({ action: "totp-confirm", code: new FormData(event.currentTarget).get("code") }, "Two-step login is on.")) window.location.reload();
      }}>
        <ol className="admin-steps">
          <li>Open Google Authenticator, Microsoft Authenticator or a similar app and choose to add an account by entering a key.</li>
          <li>Account name: <strong>OVIRA Admin</strong>. Key: <code className="admin-secret">{totp.secret.match(/.{1,4}/g).join(" ")}</code> (time-based).</li>
          <li>Type the 6-digit code the app shows.</li>
        </ol>
        <label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /></label>
        <button className="admin-button primary" type="submit">Turn on</button>
      </form> : <>
        <p>Off. Recommended for the owner and managers: even with your password, nobody can sign in without your phone.</p>
        <button className="admin-button primary" type="button" onClick={async () => { const result = await act({ action: "totp-start" }, ""); if (result) setTotp(result); }}>Set up two-step login</button>
      </>}
    </section>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {message && <p className="admin-notice" role="status">{message}</p>}
    <section className="admin-panel admin-editor">
      <h2>Where you are signed in</h2>
      <Loading state={state} label="sessions">{data => <ul className="admin-sessions">
        {data.sessions.map(session => <li key={session.createdAt + session.device}>
          <strong>{session.current ? "This device" : "Another device"}</strong> · signed in {dateTimeLabel(session.createdAt)} · last active {dateTimeLabel(session.lastSeenAt)}
          <small>{session.device}</small></li>)}
      </ul>}</Loading>
      <p className="admin-hint">Sessions end after 30 minutes without activity, and after 8 hours in any case.</p>
      <button className="admin-button danger" type="button" onClick={async () => {
        if (await act({ action: "sign-out-everywhere" }, "")) window.location.assign("/admin");
      }}>Sign out on every device</button>
    </section>
  </>;
}

export function PartnerPortal() {
  const [revision, setRevision] = useState(0);
  const state = useResource("partner", revision);
  const [error, setError] = useState("");
  async function update(values) {
    setError("");
    try { await request("partner", "PATCH", values); setRevision(value => value + 1); }
    catch (updateError) { setError(updateError.message); }
  }
  return <>
    <p className="admin-hint">These are the people OVIRA has referred to you. Accept a referral to WhatsApp them and see their message.
      Please keep these details private and use them only to arrange care. Every view is logged.</p>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <Loading state={state} label="referrals">{items => <div className="admin-list">
      {items.map(item => <div className="admin-panel admin-referral" key={item.id}>
        <div className="admin-record-name"><strong>{item.name}</strong><small>{item.referralId} · {item.city || "City not given"} · prefers {item.contact}</small></div>
        <dl className="lead-info">
          <div><dt>Preferred date and time</dt><dd>{item.preferredDate || "Not specified"}{item.preferredTime ? " · " + item.preferredTime : ""}</dd></div>
          <div><dt>Status</dt><dd>{item.partnerStatus}</dd></div>
          {item.email && <div><dt>Email</dt><dd>{item.email}</dd></div>}
          {item.message && <div className="wide"><dt>Their message</dt><dd>{item.message}</dd></div>}
        </dl>
        {item.phone && <ContactPanel leadId={item.id} phone={item.phone} />}
        {item.partnerStatus === "Sent" ? <div className="admin-post-actions">
          <button type="button" className="admin-button primary" onClick={() => void update({ id: item.id, partnerStatus: "Accepted" })}>Accept referral</button>
          <button type="button" className="admin-button quiet" onClick={() => void update({ id: item.id, partnerStatus: "Declined" })}>Decline</button>
        </div> : item.partnerStatus !== "Declined" && <form className="admin-note-form" onSubmit={event => {
          event.preventDefault();
          void update({ ...Object.fromEntries(new FormData(event.currentTarget)), id: item.id });
        }}>
          <label>Update<select name="partnerStatus" defaultValue={item.partnerStatus}>{partnerStatuses.filter(value => !["Sent", "Declined"].includes(value)).map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="grow">Note for OVIRA (optional, no medical details)<input name="note" maxLength={1000} /></label>
          <button className="admin-button quiet" type="submit">Send update</button>
        </form>}
      </div>)}
      {!items.length && <p className="admin-panel">No referrals yet.</p>}
    </div>}</Loading>
  </>;
}
