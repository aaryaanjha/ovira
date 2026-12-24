"use client";

import { useState } from "react";
import { assignableRoles, maskPhone, permissionGroups, permissionLabels, roleLabels } from "../../lib/roles.mjs";
import { request } from "./request";
import MessageSettings from "./MessageSettings";
import { Loading, useResource } from "./People";

const editableRoles = assignableRoles;

function Switch({ checked, onChange, label, disabled }) {
  return <label className="admin-switch">
    <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span aria-hidden="true" />
    <span className="visually-hidden">{label}</span>
  </label>;
}

// A sentence like "An Employee will see: Today, only their own enquiries, full phone numbers".
export function accessPreview(role, keys, name = "") {
  const has = key => keys.includes(key);
  const who = (name || (role === "employee" ? "An " : "A ") + roleLabels[role]);
  if (has("app.only")) {
    return who + " will use only the Ovira Work app: " + [has("leads.viewAssigned") && "their own clients, by name", has("calls.make") && "Call",
      has("whatsapp.send") && "WhatsApp", has("sms.send") && "SMS", has("mail.send") && "Mail"].filter(Boolean).join(", ") + ". They cannot sign in to this panel.";
  }
  const parts = ["Today"];
  if (has("dashboard.view")) parts.push("Dashboard");
  if (has("reports.view")) parts.push("Reports");
  if (has("webanalytics.view")) parts.push("Website analytics");
  if (has("leads.viewAll")) parts.push("all enquiries");
  else if (has("leads.viewAssigned")) parts.push("only their own enquiries");
  else if (has("leads.add")) parts.push("Add enquiry (cannot see the list)");
  if (has("leads.viewAll") || has("leads.viewAssigned")) {
    parts.push(has("leads.seePhone") ? "full phone numbers" : "numbers hidden as " + maskPhone("+919812345321"));
    if (has("whatsapp.send")) parts.push("WhatsApp from their own number");
  }
  if (has("content.edit")) parts.push(has("content.publish") ? "website content (can publish)" : "website content (drafts only)");
  if (has("leads.export")) parts.push("CSV export");
  if (has("users.manage")) parts.push("staff accounts");
  if (has("settings.manage")) parts.push("Settings");
  if (has("audit.view")) parts.push("Activity log");
  return who + " will see: " + parts.join(", ") + ".";
}

// Access: "By person" (pick Yash, Deepak… and flip their own switches) and "Role templates"
// (the starting switches each role gives). The owner always has everything.
export function RolesPage({ personId = "", onPersonChange }) {
  const [view, setView] = useState("people");
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState("");
  const rolesState = useResource("roles", revision);
  const peopleState = useResource("users", revision);
  // The lists reload after a save, so the "Saved" note lives here and survives the reload.
  const refresh = message => { setSaved(typeof message === "string" ? message : ""); setRevision(value => value + 1); };
  return <>
    <div className="admin-segmented" role="tablist" aria-label="Access view">
      <button type="button" role="tab" aria-selected={view === "people"} className={view === "people" ? "active" : ""} onClick={() => setView("people")}>By person</button>
      <button type="button" role="tab" aria-selected={view === "roles"} className={view === "roles" ? "active" : ""} onClick={() => setView("roles")}>Role templates</button>
    </div>
    {saved && <p className="admin-notice" role="status">{saved}</p>}
    <Loading state={rolesState} label="roles">{data => view === "roles"
      ? <RoleMatrix key={JSON.stringify(data.matrix)} data={data} onSaved={refresh} />
      : <Loading state={peopleState} label="staff">{people => <PeopleAccess people={people} matrix={data.matrix}
          selected={personId} onSelect={onPersonChange} onSaved={refresh} />}</Loading>}</Loading>
  </>;
}

// Effective switches for one person, including the older per-person website analytics flag.
const effectiveFor = person => {
  const keys = new Set(person.permissions || []);
  if (person.analyticsAccess) keys.add("webanalytics.view");
  return keys;
};
const personName = person => person.name || person.username;

function PeopleAccess({ people, matrix, selected, onSelect, onSaved }) {
  const staff = people.filter(person => !person.envManaged && person.role !== "owner" && person.role !== "partner")
    .sort((a, b) => personName(a).localeCompare(personName(b)));
  const [current, setCurrent] = useState(staff.some(person => person.id === selected) ? selected : staff[0]?.id || "");
  const pick = id => { setCurrent(id); onSelect?.(id); };
  const person = staff.find(item => item.id === current);
  if (!staff.length) return <p className="admin-panel">Nobody to give access to yet. Add your team in <strong>Staff</strong> first, then come back here.</p>;
  return <>
    <div className="admin-toolbar">
      <p>Choose a person and switch on exactly what they can open and do. Their role is only the starting point: any switch you
        change here applies to that person alone. The server checks these on every request, and every change goes to the Activity log.</p>
    </div>
    <div className="admin-access-layout">
      <nav className="admin-panel admin-access-people" aria-label="People">
        {staff.map(item => {
          const changes = Object.keys(item.overrides || {}).length;
          return <button type="button" key={item.id} className={item.id === current ? "active" : ""} aria-current={item.id === current ? "true" : undefined} onClick={() => pick(item.id)}>
            <strong>{personName(item)}</strong>
            <small>{roleLabels[item.role]}{changes ? " · " + changes + " personal" : ""}{item.active ? "" : " · disabled"}</small>
          </button>;
        })}
      </nav>
      {person && <PersonAccess key={person.id + person.role + JSON.stringify(person.overrides) + person.analyticsAccess + JSON.stringify(matrix[person.role])} person={person} matrix={matrix} onSaved={onSaved} />}
    </div>
  </>;
}

// One person's switches. The state is what they will have; the saved exceptions are worked out
// from the difference to their role, so changing their role later keeps these personal choices.
export function PersonAccess({ person, matrix, onSaved }) {
  const initial = [...effectiveFor(person)];
  const [role, setRole] = useState(person.role);
  const [keys, setKeys] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const roleKeys = matrix[role] || [];
  const dirty = role !== person.role || JSON.stringify([...keys].sort()) !== JSON.stringify([...initial].sort());
  const personal = permissionGroups.flatMap(group => group.items.map(([key]) => key)).filter(key => keys.includes(key) !== roleKeys.includes(key));
  const toggle = (key, on) => setKeys(list => on ? [...new Set([...list, key])] : list.filter(item => item !== key));

  async function save() {
    setSaving(true);
    setError("");
    try {
      if (role !== person.role) await request("users", "PATCH", { id: person.id, role });
      const overrides = Object.fromEntries(personal.map(key => [key, keys.includes(key) ? "allow" : "deny"]));
      await request("users", "POST", { action: "permissions", id: person.id, overrides });
      onSaved?.("Saved for " + personName(person) + ". They see the change the next time their page loads." + (role !== person.role ? " A role change signs them out once." : ""));
    } catch (saveError) { setError(saveError.message); } finally { setSaving(false); }
  }

  return <section className="admin-panel admin-person-access" aria-label={"Access for " + personName(person)}>
    <header className="admin-person-access-head">
      <div><h2>{personName(person)}</h2><small>{person.username}</small></div>
      <label>Starts from role<select value={role} onChange={event => setRole(event.target.value)}>
        {editableRoles.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></label>
    </header>
    <p className="admin-role-preview-line">{accessPreview(role, keys, personName(person))}</p>
    {permissionGroups.map(group => <fieldset key={group.title} className="admin-override-group">
      <legend>{group.title}</legend>
      {group.items.map(([key, label, help]) => {
        const mine = keys.includes(key) !== roleKeys.includes(key);
        return <div key={key} className="admin-override-row">
          <span>{label}{mine && <small className="admin-personal-tag">only {personName(person)}</small>}{help && <small className="admin-override-help">{help}</small>}</span>
          <Switch checked={keys.includes(key)} label={label + " for " + personName(person)} onChange={on => toggle(key, on)} />
        </div>;
      })}
    </fieldset>)}
    {error && <p className="admin-error" role="alert">{error}</p>}
    <div className="admin-post-actions admin-sticky-actions">
      <button type="button" className="admin-button primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save " + personName(person) + "'s access"}</button>
      <button type="button" className="admin-button quiet" disabled={!dirty || saving} onClick={() => { setRole(person.role); setKeys(initial); }}>Undo changes</button>
      <button type="button" className="admin-button quiet" disabled={saving || !personal.length} onClick={() => setKeys([...roleKeys])}>Same as {roleLabels[role]} role</button>
    </div>
  </section>;
}

function RoleMatrix({ data, onSaved }) {
  const [matrix, setMatrix] = useState(data.matrix);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(matrix) !== JSON.stringify(data.matrix);
  const toggle = (role, key, on) => setMatrix(current => ({
    ...current, [role]: on ? [...new Set([...current[role], key])] : current[role].filter(item => item !== key),
  }));

  async function save() {
    setSaving(true);
    setError("");
    try {
      await request("roles", "PUT", { matrix });
      onSaved("Saved. People see the change the next time their page loads.");
    } catch (saveError) { setError(saveError.message); } finally { setSaving(false); }
  }

  return <>
    <div className="admin-toolbar">
      <p>These are the starting switches for each role: a new person gets them until you change their own switches in <strong>By person</strong>.
        Changing a template here changes everyone with that role, except the switches you set for a person by name. The owner always has everything.
        The server checks these on every request, so a hidden button is never the only protection.</p>
    </div>
    <div className="admin-panel admin-roles">
      <div className="admin-table-wrap"><table className="admin-role-table">
        <thead><tr><th scope="col">Permission</th>{editableRoles.map(role => <th key={role} scope="col">{roleLabels[role]}</th>)}</tr></thead>
        {permissionGroups.map(group => <tbody key={group.title}>
          <tr className="admin-role-group"><th scope="rowgroup" colSpan={editableRoles.length + 1}>{group.title}</th></tr>
          {group.items.map(([key, label, help]) => <tr key={key}>
            <th scope="row"><span>{label}</span>{help && <small>{help}</small>}</th>
            {editableRoles.map(role => <td key={role}>
              <Switch checked={matrix[role].includes(key)} label={label + " for " + roleLabels[role]} onChange={on => toggle(role, key, on)} />
            </td>)}
          </tr>)}
        </tbody>)}
      </table></div>
    </div>
    <section className="admin-panel admin-editor">
      <h2>Preview</h2>
      <ul className="admin-role-preview">{editableRoles.map(role => <li key={role}>{accessPreview(role, matrix[role])}</li>)}</ul>
    </section>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <div className="admin-post-actions admin-sticky-actions">
      <button type="button" className="admin-button primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save permissions"}</button>
      <button type="button" className="admin-button quiet" disabled={!dirty || saving} onClick={() => setMatrix(data.matrix)}>Undo changes</button>
      <button type="button" className="admin-button quiet" disabled={saving} onClick={() => {
        if (window.confirm("Put every role back to the starting switches? Nothing is saved until you press Save.")) setMatrix(data.defaults);
      }}>Reset to defaults</button>
    </div>
  </>;
}

// WhatsApp & email: the WhatsApp Business number, the mailbox and the message on assignment.
export function CallingSettings() {
  const [revision, setRevision] = useState(0);
  const state = useResource("telephony", revision);
  const messages = useResource("client-messages", revision);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save(resource, method, values, message) {
    setError("");
    setNotice("");
    try { await request(resource, method, values); setNotice(message); setRevision(value => value + 1); return true; }
    catch (saveError) { setError(saveError.message); return false; }
  }
  const form = event => Object.fromEntries(new FormData(event.currentTarget));
  return <Loading state={state} label="calling settings">{data => <>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}

    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      void save("telephony", "PATCH", { whatsapp: form(event) }, "WhatsApp settings saved.");
    }}>
      <h2>Office WhatsApp Business number {data.whatsappReady ? <span className="admin-tag" data-status="Active">Connected</span> : <span className="admin-tag">Not set up</span>}</h2>
      <p>Each person writes from their own WhatsApp number, set on their account under Staff. This office number is used only by people without one. The access token, app secret, templates and webhook below work for every number in your Meta business account. Values come from Meta → WhatsApp Manager and the app's API setup page.</p>
      <div className="admin-editor-fields">
        <label>Office WhatsApp number<input name="displayNumber" type="tel" defaultValue={data.whatsapp.displayNumber} maxLength={40} placeholder="+91 97180 02755" /></label>
        <label>Phone number ID<input name="phoneNumberId" defaultValue={data.whatsapp.phoneNumberId} maxLength={40} inputMode="numeric" autoComplete="off" /></label>
        <label>Access token<input name="accessToken" type="password" maxLength={600} autoComplete="new-password" placeholder={data.whatsapp.accessToken || "Permanent system-user token"} /></label>
        <label>App secret<input name="appSecret" type="password" maxLength={200} autoComplete="new-password" placeholder={data.whatsapp.appSecret || "From the Meta app's basic settings"} /></label>
        <label>Opening template name<input name="templateName" defaultValue={data.whatsapp.templateName} maxLength={120} placeholder="enquiry_followup" />
          <small>An approved template, used until the patient replies.</small></label>
        <label>Template language<input name="templateLanguage" defaultValue={data.whatsapp.templateLanguage} maxLength={10} /></label>
        <label>Template fills in<select name="templateParams" defaultValue={data.whatsapp.templateParams}>
          <option value="none">Nothing</option><option value="name">{"{{1}}"} = first name</option><option value="name_ref">{"{{1}}"} = first name, {"{{2}}"} = reference</option></select></label>
        <label>Graph API version<input name="graphVersion" defaultValue={data.whatsapp.graphVersion} maxLength={6} /></label>
      </div>
      <button type="submit" className="admin-button primary">Save WhatsApp settings</button>
      <div className="admin-webhooks">
        <p><strong>Webhook address</strong> (Meta app → WhatsApp → Configuration): <code>{data.webhooks.whatsapp}</code></p>
        <p><strong>Verify token:</strong> <code>{data.webhooks.whatsappVerifyToken}</code>. Subscribe to the <code>messages</code> field.</p>
      </div>
    </form>
    <Loading state={messages} label="message settings">{data => <MessageSettings key={revision} data={data} save={save} />}</Loading>
  </>}</Loading>;
}

export { permissionLabels };
