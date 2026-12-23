"use client";

import { useState } from "react";
import { dateTimeLabel } from "../../lib/content.mjs";
import { request } from "./request";
import { Loading, useResource } from "./People";

const statusWords = { pending: "Waiting for approval", approved: "Approved", blocked: "Blocked" };
const lockWords = { full: "Fully locked", kiosk: "Kept on the app", off: "Not locked" };
const isWeb = device => device.appVersion === "web";
const workedFor = shift => {
  const minutes = Math.max(0, Math.round(((shift.endedAt ? Date.parse(shift.endedAt) : Date.now()) - Date.parse(shift.startedAt)) / 60000));
  return Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
};

// The phones and tablets that run the Ovira Work app: approve, block and lock them, start or end a
// shift, and set up the SMS, email and assignment messages that the app sends.
export default function StaffPhones({ user }) {
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const phones = useResource("staff-phones", revision);
  const settings = useResource(user.role === "owner" || user.permissions?.includes("settings.manage") ? "client-messages" : "me", revision);

  async function save(resource, method, values, message) {
    setError("");
    setNotice("");
    try { await request(resource, method, values); setNotice(message); setRevision(value => value + 1); return true; }
    catch (saveError) { setError(saveError.message); return false; }
  }
  const change = (values, message, question) => {
    if (!question || window.confirm(question)) void save("staff-phones", "POST", values, message);
  };

  return <>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    <Loading state={phones} label="staff phones">{data => <>
      <section className="admin-panel admin-editor">
        <h2>Phones and tablets</h2>
        <p>The app is for people with the Care executive role. A company phone or tablet with the Android app appears here when the app first opens.
          Any other device, such as an iPhone, iPad or personal phone, appears after someone signs in on it at <strong>ovirascience.com/work</strong>.
          Nothing opens on a device until the owner approves it. Only company devices with the Android app can be locked.</p>
        {data.devices.length === 0 ? <p className="admin-hint">No devices yet.</p> : <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Device</th><th scope="col">Used by</th><th scope="col">Status</th><th scope="col">Lock</th><th scope="col">Last seen</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{data.devices.map(device => <tr key={device.id}>
            <td>{device.model || "Unknown phone"}<br /><small>{isWeb(device) ? "In the browser" : "App " + (device.appVersion || "?")} · added {dateTimeLabel(device.createdAt)}</small></td>
            <td>{device.person || "Nobody yet"}</td>
            <td><span className="admin-tag" data-status={device.status === "approved" ? "Active" : device.status === "pending" ? "New" : "Closed"}>{statusWords[device.status]}</span></td>
            <td>{isWeb(device) ? "Cannot be locked" : device.released ? "Given back" : lockWords[device.reportedLock] || "Not reported yet"}{!isWeb(device) && !device.locked && !device.released && <><br /><small>Unlock requested</small></>}</td>
            <td>{dateTimeLabel(device.lastSeenAt)}</td>
            <td><div className="admin-post-actions">
              {device.status !== "approved" && user.role === "owner" && <button type="button" className="admin-button primary" onClick={() => change({ id: device.id, action: "approve" }, "Approved. The person can sign in now.")}>Approve</button>}
              {device.status === "approved" && user.role === "owner" && !isWeb(device) && !device.released && (device.locked
                ? <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "unlock" }, "The phone unlocks within a minute.",
                  "Unlock this phone? The person can open other apps until you lock it again.")}>Unlock</button>
                : <button type="button" className="admin-button primary" onClick={() => change({ id: device.id, action: "lock" }, "The phone locks within a minute.")}>Lock</button>)}
              {device.status !== "blocked" && <button type="button" className="admin-button danger" onClick={() => change({ id: device.id, action: "block" }, "Blocked and signed out.",
                "Block this device? It is signed out at once.")}>Block</button>}
              {user.role === "owner" && !isWeb(device) && (device.released
                ? <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "keep" }, "Saved.")}>Do not give back</button>
                : <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "release" }, "The app gives up control of the phone within a minute.",
                  "Give this phone back for normal use? The app removes its lock and all restrictions. To lock it again the phone has to be reset.")}>Give back</button>)}
              {device.status !== "approved" && <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "remove" }, "Removed.")}>Remove</button>}
            </div></td>
          </tr>)}</tbody>
        </table></div>}
      </section>

      <section className="admin-panel admin-editor">
        <h2>Shifts</h2>
        <p>Staff start and end their shift on the phone. You can also do it here. Clients are only visible in the app during a shift.</p>
        <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Now</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{data.people.map(person => <tr key={person.id}>
            <td>{person.name}{!person.hasWorkPhone && <><br /><small>No work phone number saved, so calls cannot ring them. Add it in Staff.</small></>}</td>
            <td>{person.onShift ? <span className="admin-tag" data-status="Active">On shift</span> : "Off"}</td>
            <td><button type="button" className="admin-button quiet" onClick={() => change({ userId: person.id, action: person.onShift ? "shift-end" : "shift-start" },
              person.onShift ? "Shift ended." : "Shift started.")}>{person.onShift ? "End shift" : "Start shift"}</button></td>
          </tr>)}</tbody>
        </table></div>
        {data.shifts.length > 0 && <details><summary>Last 7 days ({data.shifts.length})</summary><div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Started</th><th scope="col">Ended</th><th scope="col">Time</th></tr></thead>
          <tbody>{data.shifts.map(shift => <tr key={shift.id}>
            <td>{shift.name}</td><td>{dateTimeLabel(shift.startedAt)}<br /><small>by {shift.startedBy}</small></td>
            <td>{shift.endedAt ? <>{dateTimeLabel(shift.endedAt)}<br /><small>by {shift.endedBy}</small></> : "Still on"}</td><td>{workedFor(shift)}</td>
          </tr>)}</tbody>
        </table></div></details>}
      </section>
    </>}</Loading>
    <Loading state={settings} label="message settings">{data => data.sms ? <MessageSettings key={revision} data={data} save={save} /> : null}</Loading>
  </>;
}

const field = (event, name) => new FormData(event.currentTarget).get(name);

function MessageSettings({ data, save }) {
  const [templates, setTemplates] = useState(data.sms.templates);
  const edit = (index, values) => setTemplates(list => list.map((item, at) => at === index ? { ...item, ...values } : item));
  const tag = ready => ready ? <span className="admin-tag" data-status="Active">Connected</span> : <span className="admin-tag">Not set up</span>;
  return <>
    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      void save("client-messages", "PATCH", { sms: { senderId: field(event, "senderId"), entityId: field(event, "entityId"), templates } }, "SMS settings saved.");
    }}>
      <h2>SMS {tag(data.smsReady)}</h2>
      <p>SMS goes out through the same Exotel account as calls. Indian rules allow only DLT-approved texts, so paste each one exactly as it was approved.
        Write {"{client}"}, {"{executive}"}, {"{number}"}, {"{reference}"} or {"{time}"} where the approved text has a variable. Keep texts neutral: other people may see the client's phone.</p>
      <div className="admin-editor-fields">
        <label>Sender name<input name="senderId" defaultValue={data.sms.senderId} maxLength={14} placeholder="OVIRAS" autoComplete="off" /></label>
        <label>DLT entity ID<input name="entityId" defaultValue={data.sms.entityId} maxLength={40} inputMode="numeric" autoComplete="off" /></label>
      </div>
      {templates.map((item, index) => <fieldset key={item.id || index} className="admin-override-group">
        <legend>SMS {index + 1}</legend>
        <div className="admin-editor-fields">
          <label>Name staff see<input value={item.name} required maxLength={80} onChange={event => edit(index, { name: event.target.value })} /></label>
          <label>DLT template ID<input value={item.dltTemplateId} required maxLength={40} inputMode="numeric" onChange={event => edit(index, { dltTemplateId: event.target.value })} /></label>
        </div>
        <label>Approved text<textarea value={item.text} required rows={3} maxLength={1000} onChange={event => edit(index, { text: event.target.value })} /></label>
        <button type="button" className="admin-button danger" onClick={() => setTemplates(list => list.filter((_, at) => at !== index))}>Remove</button>
      </fieldset>)}
      <div className="admin-post-actions">
        <button type="button" className="admin-button quiet" onClick={() => setTemplates(list => [...list, { name: "", dltTemplateId: "", text: "" }])}>Add an SMS</button>
        <button type="submit" className="admin-button primary">Save SMS settings</button>
      </div>
    </form>

    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      void save("client-messages", "PATCH", { mail: { address: field(event, "address"), password: field(event, "password") } }, "Mailbox saved.");
    }}>
      <h2>Titan mailbox {tag(data.mailReady)}</h2>
      <p>All client email goes out from this one mailbox, and replies from known clients appear in the app without the address.
        In Titan, turn on access for other apps first. The password is kept on the server and never shown again.</p>
      <div className="admin-editor-fields">
        <label>Mailbox address<input name="address" type="email" defaultValue={data.mail.address} maxLength={254} placeholder="care@ovirascience.com" autoComplete="off" /></label>
        <label>Mailbox password<input name="password" type="password" maxLength={200} autoComplete="new-password" placeholder={data.mail.hasPassword ? "Saved. Leave blank to keep it." : "Password or app password"} /></label>
      </div>
      <button type="submit" className="admin-button primary">Save mailbox</button>
    </form>

    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      void save("client-messages", "PATCH", { assignment: { ...values, enabled: values.enabled === "on" } }, "Assignment message saved.");
    }}>
      <h2>Message when a client is assigned</h2>
      <p>Tells the client who will look after them and which Ovira number to call. It goes by every channel you fill in below.</p>
      <label className="admin-checkbox"><input type="checkbox" name="enabled" defaultChecked={data.assignment.enabled} /> Send it automatically</label>
      <div className="admin-editor-fields">
        <label>WhatsApp template name<input name="whatsappTemplate" defaultValue={data.assignment.whatsappTemplate} maxLength={120} placeholder="contact_person" />
          <small>An approved template with {"{{1}}"} = client, {"{{2}}"} = executive, {"{{3}}"} = Ovira number.</small></label>
        <label>SMS<select name="smsTemplateId" defaultValue={data.assignment.smsTemplateId}><option value="">Do not send an SMS</option>
          {data.sms.templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Email subject<input name="emailSubject" defaultValue={data.assignment.emailSubject} maxLength={200} /></label>
      </div>
      <label>Email text<textarea name="emailBody" rows={6} defaultValue={data.assignment.emailBody} maxLength={3000} /></label>
      <button type="submit" className="admin-button primary">Save assignment message</button>
    </form>

    <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      void save("client-messages", "PATCH", { officeNumbers: field(event, "officeNumbers") }, "Office numbers saved.");
    }}>
      <h2>Who else may ring the staff phones</h2>
      <p>The phones only accept calls from your Ovira numbers. Add office or manager numbers that may also ring them, one per line.</p>
      <label>Office numbers<textarea name="officeNumbers" rows={3} defaultValue={data.officeNumbers.join("\n")} placeholder="+91 98XXX XXXXX" /></label>
      <button type="submit" className="admin-button primary">Save office numbers</button>
    </form>
  </>;
}
