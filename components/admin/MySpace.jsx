"use client";
// The ten things on a person's own page (/staff/name), and the owner's list for giving tasks.
import { useEffect, useState } from "react";
import { request } from "./request";
import { Loading, useResource } from "./People";

export const spaceGroups = [
  { title: "Home", items: [["home", "My Home", "", "⌂"]] },
  { title: "My day", items: [["attendance", "My Attendance", "", "✓"], ["calendar", "Calendar", "", "▦"], ["tasks", "Today’s Task", "", "☑"], ["reminders", "My Reminder", "", "⏰"]] },
  { title: "My files", folded: true, items: [["powerpoint", "My PowerPoint", "", "▤"], ["excel", "My Excel", "", "▥"], ["word", "My Word", "", "▧"], ["gallery", "My Gallery", "", "▨"]] },
  { title: "Me", folded: true, items: [["profile", "My Profile", "", "◉"], ["company", "My Ovira", "", "✦"]] },
];
export const spaceItems = spaceGroups.flatMap(group => group.items);

const endings = { word: ".docx", excel: ".xlsx", powerpoint: ".pptx", gallery: "image/png,image/jpeg,image/webp" };
const pathFor = person => "my-space" + (person ? "?person=" + encodeURIComponent(person) : "");

const readBase64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

// Says so while the page is open and one of your own reminders is due.
export function useDueReminder(person) {
  const [title, setTitle] = useState("");
  useEffect(() => {
    if (!person) return;
    let open = true;
    const look = () => request("my-space").then(data => open && setTitle(data.items.find(item => item.kind === "reminder" && item.due && !item.done)?.title || "")).catch(() => {});
    look();
    const timer = setInterval(look, 60000);
    return () => { open = false; clearInterval(timer); };
  }, [person]);
  return title;
}

function Entries({ items, empty, change }) {
  if (!items.length) return <p className="admin-hint">{empty}</p>;
  return <ul className="space-list">{items.map(item => <li key={item.id} data-done={item.done || undefined}>
    <label className="admin-checkbox"><input type="checkbox" checked={item.done} onChange={event => change({ action: "done", id: item.id, done: event.target.checked })} />
      <span><strong>{item.title}</strong><small>{[item.kind === "reminder" ? "Reminder" : "Task", item.when, item.mine ? "" : "from " + item.by].filter(Boolean).join(" · ")}</small></span></label>
    {item.mine && <button type="button" className="admin-button danger" onClick={() => change({ action: "remove", id: item.id })}>Delete</button>}
  </li>)}</ul>;
}

function AddEntry({ kind, label, change }) {
  return <form className="admin-editor" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget, { title, due } = Object.fromEntries(new FormData(form));
    if (await change({ action: "add", kind, title, due })) form.reset();
  }}>
    <label>{label}<input name="title" maxLength={200} required /></label>
    <label>{kind === "reminder" ? "Date and time" : "Due (optional)"}<input name="due" type="datetime-local" required={kind === "reminder"} /></label>
    <button type="submit" className="admin-button primary">Add</button>
  </form>;
}

function Calendar({ items, today }) {
  const [month, setMonth] = useState(today.slice(0, 7)), [day, setDay] = useState(today);
  const [year, number] = month.split("-").map(Number);
  const step = by => setMonth(new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7));
  const cells = [...Array((new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7).fill(""),
    ...Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, index) => month + "-" + String(index + 1).padStart(2, "0"))];
  const chosen = items.filter(item => item.day === day);
  return <>
    <div className="space-month">
      <button type="button" className="admin-button quiet" aria-label="Earlier month" onClick={() => step(-1)}>‹</button>
      <h2>{new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
      <button type="button" className="admin-button quiet" aria-label="Later month" onClick={() => step(1)}>›</button>
    </div>
    <div className="space-grid">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(name => <span key={name}>{name}</span>)}
      {cells.map((date, index) => date ? <button type="button" key={date} aria-pressed={date === day} data-today={date === today || undefined}
        data-booked={items.some(item => item.day === date && !item.done) || undefined} onClick={() => setDay(date)}>{Number(date.slice(8))}</button> : <span key={index} />)}
    </div>
    {chosen.length ? <ul className="space-list">{chosen.map(item => <li key={item.id}><span><strong>{item.title}</strong><small>{item.when}</small></span></li>)}</ul> : <p className="admin-hint">Nothing set for this day.</p>}
  </>;
}

function Preview({ file, close }) {
  const href = "data:" + file.type + ";base64," + file.data;
  return <section className="admin-panel space-preview">
    <div className="space-month"><h2>{file.name}</h2><button type="button" className="admin-button quiet" onClick={close}>Close</button></div>
    {file.kind === "gallery" && <img src={href} alt={file.name} />}
    {file.paragraphs?.map((text, index) => <p key={index}>{text}</p>)}
    {file.slides?.map((lines, index) => <div key={index} className="space-slide"><small>Slide {index + 1}</small>{lines.map((line, at) => <p key={at}>{line}</p>)}</div>)}
    {file.rows && <div className="admin-table-wrap"><table><tbody>{file.rows.map((row, index) => <tr key={index}>{row.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}</tbody></table></div>}
    {file.kind !== "gallery" && <p className="admin-hint">This shows the text only. Download the file to see it as it was made.</p>}
    <a className="admin-button quiet" href={href} download={file.name}>Download</a>
  </section>;
}

function Files({ kind, data, person, change, fail }) {
  const [shown, setShown] = useState(null);
  const files = data.files.filter(file => file.kind === kind);
  const open = id => request("my-space?file=" + encodeURIComponent(id)).then(setShown).catch(error => fail(error.message));
  return <>
    <section className="admin-panel admin-editor">
      <label>Add a {kind === "gallery" ? "picture" : "file"} (up to 2 MB)<input type="file" accept={endings[kind]} onChange={async event => {
        const input = event.target, file = input.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) fail("Files must be no larger than 2 MB.");
        else await change({ action: "upload", kind, name: file.name, data: await readBase64(file) });
        input.value = "";
      }} /></label>
      {files.length ? <ul className="space-list">{files.map(file => <li key={file.id}>
        <button type="button" className="admin-button quiet" onClick={() => open(file.id)}>{file.name}</button>
        <button type="button" className="admin-button danger" onClick={() => { if (window.confirm("Delete " + file.name + "?")) { setShown(null); void change({ action: "delete-file", id: file.id }); } }}>Delete</button>
      </li>)}</ul> : <p className="admin-hint">Nothing here yet.</p>}
    </section>
    {shown && <Preview key={shown.id} file={shown} close={() => setShown(null)} />}
  </>;
}

const todays = data => data.items.filter(item => item.kind === "task" ? !item.done || (item.day || item.made) >= data.today : !item.done && item.day === data.today);

// The first thing on the page: what is waiting today, and one tap to each of the ten things.
function Home({ data, change, go }) {
  const open = data.items.filter(item => !item.done), count = kind => data.files.filter(file => file.kind === kind).length;
  const many = (number, word) => number ? number + " " + word + (number === 1 ? "" : "s") : "Nothing yet";
  const lines = {
    profile: data.person.role, company: "About us and contacts", attendance: data.attendance.checkedIn ? "You are checked in" : "Not checked in",
    calendar: many(open.filter(item => item.day === data.today).length, "entry").replace("entrys", "entries").replace("Nothing yet", "Nothing today"),
    tasks: many(open.filter(item => item.kind === "task").length, "open task"), powerpoint: many(count("powerpoint"), "file"), excel: many(count("excel"), "file"), word: many(count("word"), "file"),
    gallery: many(count("gallery"), "picture"), reminders: many(open.filter(item => item.kind === "reminder").length, "reminder"),
  };
  return <>
    <section className="space-hero">
      <div><p>{new Date(data.today + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</p><h2>Hello, {data.person.name}</h2></div>
      {data.own && !data.attendance.fromApp && <button type="button" className="admin-button" onClick={() => change({ action: data.attendance.checkedIn ? "check-out" : "check-in" })}>{data.attendance.checkedIn ? "Check out" : "Check in"}</button>}
    </section>
    <div className="space-tiles">{spaceItems.filter(([key]) => key !== "home").map(([key, label, , mark]) =>
      <button type="button" key={key} data-kind={key} onClick={() => go(key)}><span aria-hidden="true">{mark}</span><strong>{label}</strong><small>{lines[key]}</small></button>)}</div>
    <section className="admin-panel"><h2>Today</h2><Entries items={todays(data)} empty="Nothing for today." change={change} /></section>
  </>;
}

const Rows = ({ rows }) => <dl className="space-facts">{rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

function Section({ section, data, person, change, fail, go }) {
  if (section === "home") return <Home data={data} change={change} go={go} />;
  if (section === "profile") return <section className="admin-panel"><h2>{data.person.name}</h2>
    <Rows rows={[["Role", data.person.role], ["Sign-in name", data.person.username], ["Work phone", data.person.workPhone], ["With Ovira since", data.person.joined], ["Your page", "ovirascience.com/staff/" + data.person.slug]]} /></section>;
  if (section === "company") return <section className="admin-panel"><h2>{data.company.name}</h2>
    <p>Fertility care in Greater Noida West. Client privacy comes first: never share a client’s details outside Ovira’s own systems.</p>
    <Rows rows={[["Address", data.company.address], ["Phone", data.company.phone], ["Email", data.company.email], ["Website", "ovirascience.com"]]} /></section>;
  if (section === "attendance") {
    const { attendance } = data;
    return <section className="admin-panel">
      {attendance.fromApp ? <p className="admin-hint">Your shifts from Ovira Work. Start and end them there.</p>
        : data.own && <button type="button" className="admin-button primary" onClick={() => change({ action: attendance.checkedIn ? "check-out" : "check-in" })}>{attendance.checkedIn ? "Check out" : "Check in"}</button>}
      {attendance.days.length ? <div className="admin-table-wrap"><table><thead><tr><th scope="col">In</th><th scope="col">Out</th></tr></thead>
        <tbody>{attendance.days.map(row => <tr key={row.in + row.out}><td>{row.in}</td><td>{row.out || "Still in"}</td></tr>)}</tbody></table></div> : <p className="admin-hint">No attendance yet.</p>}
    </section>;
  }
  if (section === "calendar") return <section className="admin-panel"><Calendar items={data.items} today={data.today} /></section>;
  if (section === "tasks") return <section className="admin-panel">
    <Entries items={todays(data)} empty="Nothing for today." change={change} />
    <AddEntry kind="task" label={data.own ? "New task" : "Give " + data.person.name + " a task"} change={change} />
  </section>;
  if (section === "reminders") return <section className="admin-panel">
    <Entries items={data.items.filter(item => item.kind === "reminder")} empty="No reminders." change={change} />
    {data.own ? <><AddEntry kind="reminder" label="Remind me to" change={change} /><p className="admin-hint">The reminder shows while this page is open.</p></> : <p className="admin-hint">Only {data.person.name} can set their reminders.</p>}
  </section>;
  return <Files kind={section} data={data} person={person} change={change} fail={fail} />;
}

export default function MySpace({ section, person, go }) {
  const [revision, setRevision] = useState(0), [error, setError] = useState("");
  const state = useResource(pathFor(person), revision);
  async function change(values) {
    setError("");
    try { await request("my-space", "POST", { ...values, person }); setRevision(value => value + 1); return true; }
    catch (failed) { setError(failed.message); return false; }
  }
  return <>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <Loading state={state} label="your page">{data => <>
      {!data.own && <p className="admin-notice">You are looking at {data.person.name}’s page.</p>}
      <Section section={section} data={data} person={person} change={change} fail={setError} go={go} />
    </>}</Loading>
  </>;
}

// In the admin portal: everyone's page, and a quick way to give a task.
export function StaffPages() {
  const state = useResource("my-space");
  const [notice, setNotice] = useState(""), [error, setError] = useState("");
  return <Loading state={state} label="staff pages">{data => <>
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    <form className="admin-panel admin-editor" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget, { person, title, due } = Object.fromEntries(new FormData(form));
      setNotice(""); setError("");
      try { await request("my-space", "POST", { action: "add", kind: "task", person, title, due }); setNotice("Task given."); form.reset(); }
      catch (failed) { setError(failed.message); }
    }}>
      <h2>Give a task</h2>
      <label>To<select name="person" required>{data.people.map(person => <option key={person.slug} value={person.slug}>{person.name} ({person.role})</option>)}</select></label>
      <label>Task<input name="title" maxLength={200} required /></label>
      <label>Due (optional)<input name="due" type="datetime-local" /></label>
      <button type="submit" className="admin-button primary" disabled={!data.people.length}>Give task</button>
    </form>
    <section className="admin-panel"><h2>Everyone’s own page</h2>
      {data.people.length ? <div className="admin-table-wrap"><table><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Link</th></tr></thead>
        <tbody>{data.people.map(person => <tr key={person.slug}><td>{person.name}</td><td>{person.role}</td><td><a href={"/staff/" + person.slug}>ovirascience.com/staff/{person.slug}</a></td></tr>)}</tbody></table></div>
        : <p className="admin-hint">Add people under Staff first.</p>}
    </section>
  </>}</Loading>;
}
