"use client";

import { useEffect, useState } from "react";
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

// The two recording switches. Only the owner sees them.
function RecordingSettings({ data, save }) {
  const [calls, setCalls] = useState(data.calls), [shift, setShift] = useState(data.shift), [screen, setScreen] = useState(data.screen), [confirmed, setConfirmed] = useState(false);
  const starting = (calls && !data.calls) || (shift && !data.shift) || (screen && !data.screen);
  return <form className="admin-panel admin-editor" onSubmit={event => {
    event.preventDefault();
    void save("recordings", "PATCH", { calls, shift, screen, confirmed }, "Settings saved.");
  }}>
    <h2>Recording and screen viewing {data.calls || data.shift || data.screen ? <span className="admin-tag" data-status="Active">On</span> : <span className="admin-tag">Off</span>}</h2>
    <p>Works on fully locked company phones, after the executive agrees on the phone, and only during a shift. The phone shows a red “Recording” sign the whole time, and the person cannot switch it off. Files go to private storage, and only you can play or delete shift audio.</p>
    <label className="admin-checkbox"><input type="checkbox" checked={calls} onChange={event => setCalls(event.target.checked)} /> Record calls with clients</label>
    <label className="admin-checkbox"><input type="checkbox" checked={shift} onChange={event => setShift(event.target.checked)} /> Keep the microphone on during the whole shift</label>
    <label className="admin-checkbox"><input type="checkbox" checked={screen} onChange={event => setScreen(event.target.checked)} /> Let me view the screen of a locked company device during a shift</label>
    <p className="admin-hint">Shift audio also picks up clients on visits. The app asks the executive to tell the client first, and pauses if the client says no. Eight hours take about 90 MB for each person.</p>
    {starting && <label className="admin-checkbox"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> Everyone who will be recorded at work has signed their consent, and a lawyer has checked this.</label>}
    <button type="submit" className="admin-button primary" disabled={calls === data.calls && shift === data.shift && screen === data.screen}>Save settings</button>
  </form>;
}

const mapLink = place => "https://www.google.com/maps/search/?api=1&query=" + Number(place.lat).toFixed(5) + "%2C" + Number(place.lng).toFixed(5);
const Place = ({ place }) => <>{dateTimeLabel(place.at)} · <a href={mapLink(place)} target="_blank" rel="noopener noreferrer">Open map</a>{Number(place.accuracy) > 0 && <small> within {place.accuracy} m</small>}</>;

function LocationDay({ person }) {
  const [day, setDay] = useState(null), [error, setError] = useState("");
  const load = date => { setError(""); request("locations?" + new URLSearchParams({ userId: person.id, date })).then(setDay).catch(loadError => setError(loadError.message)); };
  if (error) return <small className="admin-error">{error}</small>;
  if (!day) return <button type="button" className="admin-button quiet" onClick={() => load("")}>Show a day</button>;
  return <div>
    <label>Day<input type="date" value={day.date} onChange={event => event.target.value && load(event.target.value)} /></label>
    {day.points.length ? <ul className="location-day">{day.points.map(place => <li key={place.at}><Place place={place} /></li>)}</ul> : <p className="admin-hint">No places on this day.</p>}
  </div>;
}

// Where the company phones are. Only the owner sees this.
function Locations({ data, save }) {
  const [on, setOn] = useState(data.on), [confirmed, setConfirmed] = useState(false);
  return <section className="admin-panel admin-editor">
    <h2>Location {data.on ? <span className="admin-tag" data-status="Active">On</span> : <span className="admin-tag">Off</span>}</h2>
    <p>Company phones with the Android app send their place about every 5 minutes, day and night, also outside a shift. It starts only after the executive agrees on the phone, and the phone always shows that it is on. Only you see it, and each place is deleted after {data.days} days.</p>
    <form onSubmit={event => { event.preventDefault(); void save("locations", "PATCH", { on, confirmed }, "Location setting saved."); }}>
      <label className="admin-checkbox"><input type="checkbox" checked={on} onChange={event => setOn(event.target.checked)} /> Location on all the time</label>
      {on && !data.on && <label className="admin-checkbox"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> Everyone who will be located has signed their consent, also for the time outside work, and a lawyer has checked this.</label>}
      <button type="submit" className="admin-button primary" disabled={on === data.on}>Save location setting</button>
    </form>
    {(data.on || data.people.some(person => person.last)) && <div className="admin-table-wrap"><table>
      <thead><tr><th scope="col">Person</th><th scope="col">Agreed</th><th scope="col">Last place</th><th scope="col">Day</th></tr></thead>
      <tbody>{data.people.map(person => <tr key={person.id}><td>{person.name}</td><td>{person.agreed ? "Yes" : "Not yet"}</td>
        <td>{person.last ? <Place place={person.last} /> : "None yet"}</td><td><LocationDay person={person} /></td></tr>)}</tbody>
    </table></div>}
  </section>;
}

function ShiftAudio({ shift, change }) {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState("");
  if (!shift.audio) return "None";
  if (error) return <small className="admin-error">{error}</small>;
  if (!files) return <button type="button" className="admin-button quiet" onClick={() => request("recordings?shiftId=" + encodeURIComponent(shift.id)).then(setFiles).catch(loadError => setError(loadError.message))}>Listen</button>;
  return <div className="shift-audio">
    {files.map(file => <label key={file.id}><small>{dateTimeLabel(file.startedAt)}</small><audio controls preload="none" src={"/api/admin/recording?shift=" + encodeURIComponent(file.id)} /></label>)}
    <button type="button" className="admin-button danger" onClick={() => change(shift.id)}>Delete all</button>
  </div>;
}

function OwnerLocations({ revision, save }) {
  const state = useResource("locations", revision);
  return <Loading state={state} label="location">{data => <Locations key={String(data.on)} data={data} save={save} />}</Loading>;
}

// The live view of one locked company device. Asks again every two seconds while it is open.
function ScreenView({ device, close }) {
  const [view, setView] = useState({ image: "", problem: "" });
  useEffect(() => {
    let open = true, timer;
    const ask = () => request("screen?id=" + encodeURIComponent(device.id))
      .then(data => open && setView(data)).catch(error => open && setView({ image: "", problem: error.message }))
      .finally(() => { if (open) timer = setTimeout(ask, 2000); });
    ask();
    return () => { open = false; clearTimeout(timer); request("screen", "DELETE", { id: device.id }).catch(() => {}); };
  }, [device.id]);
  return <section className="admin-panel admin-editor">
    <h2>Screen of {device.person || device.model}</h2>
    {view.problem ? <p className="admin-error">{view.problem}</p> : view.image
      ? <img src={"data:image/jpeg;base64," + view.image} alt={"The screen of " + (device.person || device.model)} style={{ maxWidth: 360, width: "100%" }} />
      : <p className="admin-hint">Waiting for the device. This takes up to 30 seconds.</p>}
    <p className="admin-hint">The device shows that you are viewing it. Each viewing is written to the activity log.</p>
    <button type="button" className="admin-button quiet" onClick={close}>Close</button>
  </section>;
}

const readBase64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

// What the care team finds under "Ovira Files".
function SharedFiles({ files, save }) {
  return <section className="admin-panel admin-editor">
    <h2>Files for the care team</h2>
    <p>PDFs and pictures (up to 2 MB) that every care executive can read in the app. Do not put client details here.</p>
    <label>Add a file<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={async event => {
      const file = event.target.files[0], input = event.target;
      if (!file) return;
      await save("staff-files", "POST", { name: file.name, type: file.type, data: await readBase64(file) }, "File added.");
      input.value = "";
    }} /></label>
    {files.length > 0 && <ul>{files.map(file => <li key={file.id}>{file.name} <small>{dateTimeLabel(file.createdAt)}</small> <button type="button" className="admin-button danger" onClick={() => { if (window.confirm("Remove " + file.name + "?")) void save("staff-files", "DELETE", { id: file.id }, "File removed."); }}>Remove</button></li>)}</ul>}
  </section>;
}

// The phones and tablets that run the Ovira Work app: approve, block and lock them, start or end a
// shift, and decide about recording.
export default function StaffPhones({ user }) {
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const phones = useResource("staff-phones", revision);
  const recording = useResource("recordings", revision);
  const files = useResource("staff-files", revision);
  const [viewing, setViewing] = useState(null);

  async function save(resource, method, values, message) {
    setError("");
    setNotice("");
    try { await request(resource, method, values); setNotice(message); setRevision(value => value + 1); return true; }
    catch (saveError) { setError(saveError.message); return false; }
  }
  const change = (values, message, question) => {
    if (!question || window.confirm(question)) void save("staff-phones", "POST", values, message);
  };

  // An approved device is blocked first, which signs it out.
  async function removeDevice(device) {
    const locked = !isWeb(device) && !device.released && ["full", "kiosk"].includes(device.reportedLock);
    if (!window.confirm((locked ? "This device was last seen locked. Press Give back first, or it may stay locked.\n\n" : "") + "Remove this device? It is signed out and leaves the list.")) return;
    if (device.status === "approved" && !await save("staff-phones", "POST", { id: device.id, action: "block" }, "Blocked.")) return;
    await save("staff-phones", "POST", { id: device.id, action: "remove" }, "Removed.");
  }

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
              {device.status === "approved" && user.role === "owner" && !isWeb(device) && device.reportedLock === "full" && <button type="button" className="admin-button quiet" onClick={() => setViewing(device)}>View screen</button>}
              {device.status !== "blocked" && <button type="button" className="admin-button danger" onClick={() => change({ id: device.id, action: "block" }, "Blocked and signed out.",
                "Block this device? It is signed out at once.")}>Block</button>}
              {user.role === "owner" && !isWeb(device) && (device.released
                ? <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "keep" }, "Saved.")}>Do not give back</button>
                : <button type="button" className="admin-button quiet" onClick={() => change({ id: device.id, action: "release" }, "The app gives up control of the phone within a minute.",
                  "Give this phone back for normal use? The app removes its lock and all restrictions. To lock it again the phone has to be reset.")}>Give back</button>)}
              <button type="button" className="admin-button danger" onClick={() => void removeDevice(device)}>Remove</button>
            </div></td>
          </tr>)}</tbody>
        </table></div>}
      </section>

      {viewing && <ScreenView key={viewing.id} device={viewing} close={() => setViewing(null)} />}

      <section className="admin-panel admin-editor">
        <h2>Shifts</h2>
        <p>Staff start and end their shift on the phone. You can also do it here. Outside a shift they still see their clients and clients can call them, but they cannot call or write.</p>
        <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Now</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{data.people.map(person => <tr key={person.id}>
            <td>{person.name}{!person.hasWorkPhone && <><br /><small>The SIM number of their company phone is not saved. Clients are told this number, so add it in Staff.</small></>}</td>
            <td>{person.onShift ? <span className="admin-tag" data-status="Active">On shift</span> : "Off"}</td>
            <td><button type="button" className="admin-button quiet" onClick={() => change({ userId: person.id, action: person.onShift ? "shift-end" : "shift-start" },
              person.onShift ? "Shift ended." : "Shift started.")}>{person.onShift ? "End shift" : "Start shift"}</button></td>
          </tr>)}</tbody>
        </table></div>
        {data.shifts.length > 0 && <details><summary>Last 7 days ({data.shifts.length})</summary><div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Person</th><th scope="col">Started</th><th scope="col">Ended</th><th scope="col">Time</th>{user.role === "owner" && <th scope="col">Audio</th>}</tr></thead>
          <tbody>{data.shifts.map(shift => <tr key={shift.id}>
            <td>{shift.name}</td><td>{dateTimeLabel(shift.startedAt)}<br /><small>by {shift.startedBy}</small></td>
            <td>{shift.endedAt ? <>{dateTimeLabel(shift.endedAt)}<br /><small>by {shift.endedBy}</small></> : "Still on"}</td><td>{workedFor(shift)}</td>
            {user.role === "owner" && <td><ShiftAudio key={revision} shift={shift} change={shiftId => { if (window.confirm("Delete all audio of this shift for good? This cannot be undone.")) void save("recordings", "DELETE", { shiftId }, "Shift audio deleted."); }} /></td>}
          </tr>)}</tbody>
        </table></div></details>}
      </section>
    </>}</Loading>
    <Loading state={files} label="shared files">{data => <SharedFiles files={data} save={save} />}</Loading>
    {user.role === "owner" && <OwnerLocations revision={revision} save={save} />}
    {user.role === "owner" && <Loading state={recording} label="recording settings">{data => <RecordingSettings key={[data.calls, data.shift, data.screen].join()} data={data} save={save} />}</Loading>}
  </>;
}
