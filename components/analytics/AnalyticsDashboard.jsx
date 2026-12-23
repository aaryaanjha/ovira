"use client";

// Website analytics dashboard, shown at /analytics and inside the admin panel. Data comes only
// from our own database through /api/admin/web-analytics, which checks the person's access.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { request } from "../admin/request";
import {
  BarList, ColumnChart, DataTable, Funnel, HeatGrid, LineChart, colors, formatDuration, formatNumber, formatPercent, shortDay,
} from "./charts";
import "./analytics.css";

const ranges = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["365d", "12 months"]];
const tabs = [["overview", "Overview"], ["acquisition", "Sources & ads"], ["audience", "Audience"], ["behaviour", "Pages & drop-off"],
  ["clicks", "Clicks & heatmap"], ["visitors", "Visitors"], ["live", "Live"], ["speed", "Speed & errors"], ["privacy", "Data & privacy"]];
const filterLabels = { channel: "Channel", device: "Device", country: "Country", source: "Source", campaign: "Campaign", landing: "Landing page", converted: "Sent an enquiry" };

const dateTime = value => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
const timeOnly = value => value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" }) : "";
const place = row => [row.city, row.region, row.country].filter(Boolean).join(", ") || "Unknown";

function queryString(params) {
  return Object.entries(params).filter(([, value]) => value !== "" && value !== undefined && value !== null)
    .map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)).join("&");
}

function useData(view, params, revision, enabled = true) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const query = queryString({ view, ...params });
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setState(current => ({ ...current, loading: true, error: "" }));
    request("web-analytics?" + query, "GET", undefined, controller.signal)
      .then(data => setState({ loading: false, data, error: "" }))
      .catch(error => { if (error.name !== "AbortError") setState(current => ({ ...current, loading: false, error: error.message })); });
    return () => controller.abort();
  }, [query, revision, enabled]);
  return state;
}

function Delta({ now, before, invert = false, percent = false }) {
  if (!before) return <span className="wa-delta">no earlier data</span>;
  const change = percent ? now - before : (now - before) / before;
  if (!Number.isFinite(change) || Math.abs(change) < 0.005) return <span className="wa-delta">no change</span>;
  const good = invert ? change < 0 : change > 0;
  return <span className={"wa-delta " + (good ? "good" : "bad")}>
    <span aria-hidden="true">{change > 0 ? "▲" : "▼"}</span> {percent ? Math.abs(change * 100).toFixed(1) + " pts" : formatPercent(Math.abs(change))}
    <span className="wa-sr"> {good ? "better" : "worse"} than the previous period</span>
  </span>;
}

function Kpi({ label, value, now, before, invert, percent, hint }) {
  return <div className="wa-kpi">
    <span className="wa-kpi-label">{label}</span>
    <strong>{value}</strong>
    <Delta now={now} before={before} invert={invert} percent={percent} />
    {hint && <small>{hint}</small>}
  </div>;
}

function Card({ title, hint, children, wide, actions }) {
  return <section className={"wa-card" + (wide ? " wide" : "")}>
    <header><div><h2>{title}</h2>{hint && <p className="wa-hint">{hint}</p>}</div>{actions}</header>
    {children}
  </section>;
}

function Insights({ items }) {
  if (!items?.length) return null;
  const icons = { serious: "!", warning: "▲", good: "✓", info: "i" };
  const names = { serious: "Fix soon", warning: "Worth a look", good: "Working well", info: "Good to know" };
  return <section className="wa-insights" aria-label="What to improve">
    <h2>What to do next</h2>
    <ul>{items.slice(0, 8).map(item => <li key={item.title} data-level={item.level}>
      <span className="wa-insight-icon" aria-hidden="true">{icons[item.level]}</span>
      <div><small>{names[item.level]}</small><strong>{item.title}</strong><p>{item.detail}</p></div>
    </li>)}</ul>
  </section>;
}

function Overview({ data, addFilter }) {
  const { current, previous } = data;
  return <>
    <div className="wa-kpis">
      <Kpi label="Visitors" value={formatNumber(current.visitors)} now={current.visitors} before={previous.visitors} />
      <Kpi label="Visits" value={formatNumber(current.sessions)} now={current.sessions} before={previous.sessions} />
      <Kpi label="Page views" value={formatNumber(current.pageviews)} now={current.pageviews} before={previous.pageviews} hint={current.pagesPerSession.toFixed(1) + " per visit"} />
      <Kpi label="Avg. time engaged" value={formatDuration(current.avgEngagedMs)} now={current.avgEngagedMs} before={previous.avgEngagedMs} />
      <Kpi label="Left without doing anything" value={formatPercent(current.bounceRate)} now={current.bounceRate} before={previous.bounceRate} invert percent />
      <Kpi label="Enquiries sent" value={formatNumber(current.leads)} now={current.leads} before={previous.leads} hint={formatPercent(current.conversionRate, 1) + " of visits"} />
      <Kpi label="Call / WhatsApp / email taps" value={formatNumber(current.contacts)} now={current.contacts} before={previous.contacts} />
      <Kpi label="Returning visitors" value={formatNumber(current.returning)} now={current.returning} before={previous.returning} hint={formatNumber(current.newVisitors) + " new"} />
    </div>
    <Insights items={data.insights} />
    <div className="wa-grid">
      <Card title="Visitors and visits per day" wide>
        <LineChart data={data.daily} label="Visitors and visits per day" series={[
          { key: "visitors", label: "Visitors", color: colors.one }, { key: "sessions", label: "Visits", color: colors.two }]} />
      </Card>
      <Card title="Enquiries per day"><ColumnChart data={data.daily} valueKey="leads" label="Enquiries" /></Card>
      <Card title="Call, WhatsApp and email taps per day"><ColumnChart data={data.daily} valueKey="contacts" label="Taps" /></Card>
      <Card title="Where visitors come from" hint="Click a row to see only those visits.">
        <BarList rows={data.channels} onSelect={row => addFilter("channel", row.name)} extra={row => row.leads ? row.leads + " enquiries" : ""} />
      </Card>
      <Card title="From first visit to enquiry" hint="How many visits reach each step.">
        <Funnel steps={data.funnel} />
      </Card>
      <Card title="What people are interested in" hint="Visits that read about each topic.">
        <BarList rows={data.topics.slice(0, 10)} labelKey="topic" extra={row => row.actionSessions ? row.actionSessions + " then got in touch" : ""} />
      </Card>
      <Card title="Most viewed pages">
        <BarList rows={data.pages.slice(0, 10)} labelKey="path" valueKey="views" extra={row => formatDuration(row.avgEngagedMs) + " avg"} />
      </Card>
    </div>
  </>;
}

function Acquisition({ data, addFilter }) {
  const percent = value => formatPercent(value, 1);
  const channelColumns = [["Channel", "name"], ["Visits", "sessions", formatNumber], ["Visitors", "visitors", formatNumber],
    ["Left at once", "bounceRate", formatPercent], ["Avg. time", "avgEngagedMs", formatDuration], ["Pages / visit", "pagesPerSession", value => value.toFixed(1)],
    ["Taps", "contacts", formatNumber], ["Enquiries", "leads", formatNumber], ["Enquiry rate", "conversionRate", percent]];
  return <div className="wa-grid">
    <Card title="Channels" wide hint="Paid search = Google Ads clicks. Click a row to filter the whole dashboard.">
      <DataTable rows={data.channels} columns={channelColumns} onRow={row => addFilter("channel", row.name)} rowKey={row => row.name} />
    </Card>
    <Card title="Sources (website or campaign source)" wide>
      <DataTable rows={data.sources} columns={[["Source", "name"], ...channelColumns.slice(1)]} onRow={row => addFilter("source", row.name)} rowKey={row => row.name} />
    </Card>
    <Card title="Ad and campaign performance" wide hint="From utm_campaign tags on your ad and social links. Tag every ad link so it shows here.">
      <DataTable rows={data.campaigns} rowKey={row => row.name + row.source + row.medium} onRow={row => addFilter("campaign", row.name)} columns={[
        ["Campaign", "name"], ["Source", "source"], ["Medium", "medium"], ["Visits", "sessions", formatNumber], ["Avg. time", "avgEngagedMs", formatDuration],
        ["Taps", "contacts", formatNumber], ["Enquiries", "leads", formatNumber],
        ["Enquiry rate", "leads", (value, row) => formatPercent(row.sessions ? value / row.sessions : 0, 1)]]}
        empty="No tagged campaigns yet. Add ?utm_source=google&utm_medium=cpc&utm_campaign=name to ad links." />
    </Card>
    <Card title="Landing pages (first page of a visit)" wide>
      <DataTable rows={data.landings} rowKey={row => row.name} onRow={row => addFilter("landing", row.name)} columns={[["Page", "name"], ...channelColumns.slice(1)]} />
    </Card>
  </div>;
}

function Audience({ data, addFilter }) {
  const extra = row => row.leads ? row.leads + " enquiries" : formatPercent(row.conversionRate, 1);
  const nr = data.newReturning;
  return <div className="wa-grid">
    <Card title="Devices"><BarList rows={data.devices} onSelect={row => addFilter("device", row.name)} extra={row => formatPercent(row.conversionRate, 1) + " enquire"} /></Card>
    <Card title="New and returning" hint="Returning needs cookie consent, so declined visits are shown separately.">
      <BarList rows={[{ name: "New visitors", sessions: nr.fresh, leads: nr.freshLeads }, { name: "Returning visitors", sessions: nr.back, leads: nr.backLeads },
        { name: "Declined cookies (anonymous)", sessions: nr.anonymous }]} extra={row => row.leads ? row.leads + " enquiries" : ""} />
    </Card>
    <Card title="Cities" hint="From the visitor's connection. Only for visitors who accepted cookies."><BarList rows={data.cities} extra={extra} /></Card>
    <Card title="States / regions"><BarList rows={data.regions} extra={extra} /></Card>
    <Card title="Countries"><BarList rows={data.countries} onSelect={row => addFilter("country", row.name)} extra={extra} /></Card>
    <Card title="Operating systems"><BarList rows={data.oses} extra={extra} /></Card>
    <Card title="Browsers"><BarList rows={data.browsers} extra={extra} /></Card>
    <Card title="Languages"><BarList rows={data.languages} /></Card>
    <Card title="Screen sizes"><BarList rows={data.screens} /></Card>
    <Card title="When people visit" wide hint="Best times to run ads and keep the phones staffed."><HeatGrid grid={data.heat} label="Visits by weekday and hour" /></Card>
    <Card title="When people send enquiries" wide><HeatGrid grid={data.heatLeads} label="Enquiries by weekday and hour" valueLabel="enquiries" /></Card>
  </div>;
}

function Behaviour({ data }) {
  const total = Math.max(1, data.scroll.total);
  return <div className="wa-grid">
    <Card title="All pages" wide hint="Exit rate = share of views where the visit ended on this page. Read to end = scrolled 90% or more.">
      <DataTable rows={data.pages} rowKey={row => row.path} columns={[["Page", "path"], ["Views", "views", formatNumber], ["Visits", "sessions", formatNumber],
        ["Avg. time", "avgEngagedMs", formatDuration], ["Avg. scroll", "avgScroll", value => value + "%"], ["Read to end", "finishRate", formatPercent],
        ["Entrances", "entries", formatNumber], ["Exits", "exits", formatNumber], ["Exit rate", "exitRate", formatPercent]]} />
    </Card>
    <Card title="Where visitors stop (last page of a visit)">
      <BarList rows={data.exits} extra={row => formatPercent(row.conversionRate, 1) + " enquired"} />
    </Card>
    <Card title="How far down the page people scroll" hint="Share of all page views.">
      <BarList rows={[["25% of the page", data.scroll.s25], ["Half the page", data.scroll.s50], ["75% of the page", data.scroll.s75], ["The end (90%+)", data.scroll.s90]]
        .map(([name, value]) => ({ name, value: value / total }))} valueKey="value" format={value => formatPercent(value)} />
    </Card>
    <Card title="Steps to an enquiry"><Funnel steps={data.funnel} /></Card>
    <Card title="Interest by topic" hint="Which treatments and topics people read about, and how many then got in touch.">
      <DataTable rows={data.topics} rowKey={row => row.topic} columns={[["Topic", "topic"], ["Visits", "sessions", formatNumber], ["Views", "views", formatNumber],
        ["Avg. time", "avgEngagedMs", formatDuration], ["Then got in touch", "actionSessions", formatNumber]]} />
    </Card>
  </div>;
}

function Heatmap({ params, pages }) {
  const [path, setPath] = useState(pages[0]?.path || "/");
  const [device, setDevice] = useState("desktop");
  const state = useData("heatmap", { ...params, path, device }, 0);
  const frame = useRef(null);
  const holder = useRef(null);
  const [scale, setScale] = useState(1);
  const frameWidth = device === "mobile" ? 390 : 1280;
  const frameHeight = device === "mobile" ? 760 : 820;

  useEffect(() => {
    if (!holder.current) return undefined;
    const observer = new ResizeObserver(entries => setScale(Math.min(1, entries[0].contentRect.width / frameWidth)));
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, [frameWidth]);

  const draw = useCallback(() => {
    const doc = frame.current?.contentDocument;
    const points = state.data?.points;
    if (!doc?.body || !points) return;
    doc.getElementById("wa-heat-layer")?.remove();
    const width = doc.documentElement.scrollWidth;
    const height = Math.min(16000, doc.documentElement.scrollHeight);
    const canvas = doc.createElement("canvas");
    canvas.id = "wa-heat-layer";
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute("style", `position:absolute;left:0;top:0;width:${width}px;height:${height}px;pointer-events:none;z-index:2147483647`);
    const context = canvas.getContext("2d");
    const radius = device === "mobile" ? 22 : 28;
    for (const point of points) {
      const x = point.x / 1000 * width;
      if (point.y > height) continue;
      const gradient = context.createRadialGradient(x, point.y, 0, x, point.y, radius);
      gradient.addColorStop(0, "rgba(0,0,0,0.35)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      context.fillStyle = gradient;
      context.fillRect(x - radius, point.y - radius, radius * 2, radius * 2);
    }
    // Turn darkness into a blue → yellow → red heat scale.
    const image = context.getImageData(0, 0, width, height);
    const pixels = image.data;
    for (let index = 0; index < pixels.length; index += 4) {
      const alpha = pixels[index + 3];
      if (!alpha) continue;
      const heat = alpha / 255;
      pixels[index] = Math.round(255 * Math.min(1, heat * 2));
      pixels[index + 1] = Math.round(255 * (heat < 0.5 ? heat * 2 : 2 - heat * 2));
      pixels[index + 2] = Math.round(255 * Math.max(0, 1 - heat * 3));
      pixels[index + 3] = Math.min(220, 60 + alpha * 1.6);
    }
    context.putImageData(image, 0, 0);
    for (const point of points.filter(item => item.rage)) {
      context.strokeStyle = "#6a4ce2";
      context.lineWidth = 3;
      context.beginPath();
      context.arc(point.x / 1000 * width, point.y, 12, 0, Math.PI * 2);
      context.stroke();
    }
    doc.body.appendChild(canvas);
    // Start where the clicks are, not at the top of the page.
    const ys = points.map(point => point.y).sort((a, b) => a - b);
    if (ys.length) frame.current.contentWindow.scrollTo(0, Math.max(0, ys[Math.floor(ys.length / 2)] - 300));
  }, [state.data, device]);

  useEffect(() => { draw(); }, [draw]);

  return <Card title="Click heatmap" wide hint="Where people click on a page. Red = most clicks, purple rings = frustrated repeated clicks. Scroll inside the page to see more."
    actions={<div className="wa-inline-controls">
      <label>Page<select value={path} onChange={event => setPath(event.target.value)}>
        {[...new Set([path, ...pages.map(page => page.path)])].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <div className="wa-segmented" role="group" aria-label="Device">
        {[["desktop", "Desktop"], ["mobile", "Mobile"]].map(([value, name]) => <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)}>{name}</button>)}
      </div>
    </div>}>
    <p className="wa-hint">{state.loading ? "Loading clicks…" : state.error || formatNumber(state.data?.points.length || 0) + " clicks on this page (" + device + ")."}</p>
    <div className="wa-heatmap" ref={holder} style={{ height: frameHeight * scale }}>
      <iframe ref={frame} key={path + device} title={"Heatmap of " + path} src={path} onLoad={() => setTimeout(draw, 600)}
        style={{ width: frameWidth, height: frameHeight, transform: `scale(${scale})` }} sandbox="allow-same-origin allow-scripts" />
    </div>
  </Card>;
}

function Clicks({ data, params }) {
  const pages = data.pages.map(page => ({ path: page.path }));
  return <div className="wa-grid">
    <Heatmap params={params} pages={pages} />
    <Card title="Most clicked buttons and links" wide>
      <DataTable rows={data.clicks} columns={[["Page", "path"], ["Clicked", "label", value => value || "(empty area)"], ["Goes to", "target"],
        ["Clicks", "clicks", formatNumber], ["Visits", "sessions", formatNumber]]} />
    </Card>
    <Card title="Call, WhatsApp, email and directions taps">
      <DataTable rows={data.contactActions} columns={[["Action", "label"], ["Page", "path"], ["Taps", "clicks", formatNumber], ["Visits", "sessions", formatNumber]]} empty="No taps yet." />
    </Card>
    <Card title="Frustrated clicks" hint="Three fast clicks in the same spot usually mean something looks clickable but doesn't work.">
      <DataTable rows={data.rage} columns={[["Page", "path"], ["Element", "label", value => value || "(empty area)"], ["Times", "clicks", formatNumber], ["Visits", "sessions", formatNumber]]} empty="None. Good." />
    </Card>
  </div>;
}

function Journey({ target, onClose, onForget }) {
  const state = useData("journey", target, 0);
  const icons = { pageview: "▤", click: "•", rage: "‼", contact: "☎", outbound: "↗", form_start: "✎", lead: "★", error: "⚠" };
  const words = { click: "Clicked", rage: "Clicked repeatedly", contact: "Tapped", outbound: "Left for", form_start: "Started form", lead: "Sent an enquiry", error: "Page error" };
  const data = state.data;
  return <section className="wa-journey" aria-label="Visitor journey">
    <header><h2>Visitor journey</h2><button type="button" className="admin-button quiet" onClick={onClose}>Back to list</button></header>
    {state.loading && <p className="wa-hint">Loading…</p>}
    {state.error && <p className="admin-error" role="alert">{state.error}</p>}
    {data && <>
      {data.profile ? <dl className="wa-profile">
        <div><dt>First seen</dt><dd>{dateTime(data.profile.firstSeen)}</dd></div>
        <div><dt>Last seen</dt><dd>{dateTime(data.profile.lastSeen)}</dd></div>
        <div><dt>Visits</dt><dd>{data.profile.sessions}</dd></div>
        <div><dt>Page views</dt><dd>{data.profile.pageviews}</dd></div>
        <div><dt>Location</dt><dd>{place(data.profile)}</dd></div>
        <div><dt>Network (masked IP)</dt><dd>{data.profile.ipMasked || "—"}</dd></div>
        <div><dt>Device</dt><dd>{data.profile.device} · {data.profile.os} · {data.profile.browser}</dd></div>
        <div><dt>First came from</dt><dd>{data.profile.firstChannel} · {data.profile.firstSource}{data.profile.firstCampaign ? " · " + data.profile.firstCampaign : ""}</dd></div>
        <div><dt>First page</dt><dd>{data.profile.firstLanding}</dd></div>
        <div><dt>Enquiries / taps</dt><dd>{data.profile.leads} / {data.profile.contacts}</dd></div>
      </dl> : <p className="wa-hint">This visitor declined cookies, so only this one anonymous visit is shown.</p>}
      {data.interests.length > 0 && <div className="wa-chips" aria-label="Interests">{data.interests.map(item => <span key={item.topic} className="wa-chip">{item.topic} · {formatDuration(item.engagedMs)}</span>)}</div>}
      {data.sessions.map(session => <article className="wa-session" key={session.id}>
        <h3>{dateTime(session.startedAt)} · {session.channel} ({session.source}) · {session.device}{session.city ? " · " + session.city : ""}</h3>
        <p className="wa-hint">{session.pageviews} pages · {formatDuration(session.engagedMs)} engaged · scrolled up to {session.maxScroll}%{session.utmCampaign ? " · campaign " + session.utmCampaign : ""}{session.utmTerm ? " · keyword \"" + session.utmTerm + "\"" : ""}{session.referrer ? " · from " + session.referrer : ""}</p>
        <ol className="wa-timeline">{session.timeline.map((item, index) => <li key={index} data-kind={item.kind}>
          <span className="wa-timeline-time">{timeOnly(item.at)}</span>
          <span aria-hidden="true" className="wa-timeline-icon">{icons[item.kind] || "•"}</span>
          {item.kind === "pageview"
            ? <span>Viewed <strong>{item.path}</strong> <small>{item.topic} · {formatDuration(item.engagedMs)} · scrolled {item.scroll}%{item.exit ? " · left the site here" : ""}</small></span>
            : <span>{words[item.kind] || item.kind} <strong>{item.label || item.target || ""}</strong> <small>on {item.path}</small></span>}
        </li>)}</ol>
      </article>)}
      {data.visitorId && <button type="button" className="admin-button danger" onClick={() => onForget(data.visitorId)}>Delete all data about this visitor</button>}
    </>}
  </section>;
}

function Visitors({ params, revision, onForget }) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const state = useData("visits", { ...params, page, q: query }, revision, !open);
  if (open) return <Journey target={open} onClose={() => setOpen(null)} onForget={async id => { if (await onForget(id)) setOpen(null); }} />;
  const data = state.data;
  return <Card title="Every visit" wide hint="Newest first. Click a visit to see the full journey: every page, click and tap."
    actions={<form className="wa-inline-controls" onSubmit={event => { event.preventDefault(); setPage(0); setQuery(search); }}>
      <label>Search<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="City, source, page, campaign…" maxLength={60} /></label>
      <button type="submit" className="admin-button quiet">Search</button>
    </form>}>
    {state.error && <p className="admin-error" role="alert">{state.error}</p>}
    {data && <>
      <DataTable rows={data.items} rowKey={row => row.id} onRow={row => setOpen(row.visitorId ? { visitor: row.visitorId } : { session: row.id })} columns={[
        ["Started", "startedAt", dateTime], ["Visitor", "visitorId", (value, row) => value ? (row.isNew ? "New" : "Returning") : "Anonymous"],
        ["Came from", "channel", (value, row) => value + " · " + row.source], ["Campaign", "utmCampaign"], ["First page", "landing"], ["Last page", "exitPage"],
        ["Pages", "pageviews", formatNumber], ["Time", "engagedMs", formatDuration], ["Device", "device", (value, row) => value + " · " + row.os],
        ["Location", "city", (value, row) => place(row)], ["Masked IP", "ipMasked"],
        ["Result", "leads", (value, row) => value ? "★ Enquiry" : row.contacts ? "☎ Tapped contact" : row.formStarts ? "Started form" : "—"]]}
        empty="No visits in this period." />
      <div className="admin-pagination">
        <button type="button" className="admin-button quiet" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Newer</button>
        <span>{formatNumber(data.total)} visits · page {page + 1} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
        <button type="button" className="admin-button quiet" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage(value => value + 1)}>Older</button>
      </div>
    </>}
  </Card>;
}

function Live({ data, onRefresh }) {
  useEffect(() => {
    const timer = setInterval(onRefresh, 30000);
    return () => clearInterval(timer);
  }, [onRefresh]);
  return <Card title={formatNumber(data.live.length) + " people on the site right now"} wide hint="Active in the last 5 minutes. Updates every 30 seconds.">
    <DataTable rows={data.live} rowKey={row => row.id} columns={[["On page", "page"], ["Came from", "channel", (value, row) => value + " · " + row.source],
      ["Device", "device"], ["Location", "city", (value, row) => place(row)], ["Pages", "pageviews", formatNumber], ["Started", "startedAt", dateTime], ["Last action", "lastAt", timeOnly]]}
      empty="Nobody right now." />
  </Card>;
}

function Speed({ data }) {
  const verdict = (metric, value) => {
    const limits = { LCP: [2500, 4000], INP: [200, 500], CLS: [100, 250] };
    const [good, poor] = limits[metric];
    return value <= good ? "Good" : value <= poor ? "Needs work" : "Poor";
  };
  const show = (metric, value) => metric === "CLS" ? (value / 1000).toFixed(2) : formatDuration(value).replace(/^0s$/, Math.round(value) + "ms");
  return <div className="wa-grid">
    <Card title="Page speed (real visitors)" wide hint="75th percentile: 3 in 4 visitors get this or better. Google uses these for rankings.">
      <div className="wa-kpis small">{[["LCP", "Main content appears"], ["INP", "Reacts to taps"], ["CLS", "Layout stays still"]].map(([metric, name]) => {
        const item = data.vitals.overall[metric];
        return <div className="wa-kpi" key={metric}><span className="wa-kpi-label">{name} ({metric})</span>
          <strong>{item.samples ? (metric === "INP" ? Math.round(item.p75) + "ms" : show(metric, item.p75)) : "—"}</strong>
          <span className={"wa-delta " + (item.samples ? (verdict(metric, item.p75) === "Good" ? "good" : "bad") : "")}>{item.samples ? verdict(metric, item.p75) : "Collecting"}</span>
          <small>{formatNumber(item.samples)} samples</small></div>;
      })}</div>
    </Card>
    <Card title="Slowest pages (main content)">
      <DataTable rows={data.vitals.pages} columns={[["Page", "path"], ["Appears after", "p75", value => (value / 1000).toFixed(1) + "s"], ["Samples", "samples", formatNumber]]} empty="Not enough data yet." />
    </Card>
    <Card title="Page errors seen by visitors">
      <DataTable rows={data.errors} columns={[["Error", "label"], ["Page", "path"], ["Times", "count", formatNumber]]} empty="No errors. Good." />
    </Card>
  </div>;
}

function Privacy({ onForget }) {
  const state = useData("storage", {}, 0);
  const [ignored, setIgnored] = useState(false);
  const [visitorId, setVisitorId] = useState("");
  useEffect(() => { try { setIgnored(localStorage.getItem("ovira_analytics_ignore") === "1"); } catch {} }, []);
  function toggle() {
    try {
      if (ignored) localStorage.removeItem("ovira_analytics_ignore");
      else localStorage.setItem("ovira_analytics_ignore", "1");
      setIgnored(!ignored);
    } catch {}
  }
  return <div className="wa-grid">
    <Card title="Your data stays yours" wide>
      <ul className="wa-list">
        <li>Everything on this page is collected by our own website and stored in our own database. Google Analytics runs separately, only for visitors who accept cookies, and its numbers will differ from these.</li>
        <li>Only the owner and the staff the owner allows can open this page. Every view, export and deletion is written to the activity log.</li>
        <li>Visitors are asked for cookie consent. Without it we keep anonymous counts only: no visitor ID, no IP and no city.</li>
        <li>Full IP addresses are never stored. We keep a masked IP (last part removed) and a one-way code to count unique networks.</li>
        <li>Nothing typed into forms is ever collected here. Names and phone numbers stay in Enquiries only.</li>
        <li>Raw data is deleted automatically after {state.data?.retentionDays || 400} days.</li>
      </ul>
    </Card>
    <Card title="Stored right now">
      {state.data ? <dl className="wa-profile">
        <div><dt>Visitors (with consent)</dt><dd>{formatNumber(state.data.visitors)}</dd></div>
        <div><dt>Visits</dt><dd>{formatNumber(state.data.sessions)}</dd></div>
        <div><dt>Page views</dt><dd>{formatNumber(state.data.pageviews)}</dd></div>
        <div><dt>Clicks and other events</dt><dd>{formatNumber(state.data.events)}</dd></div>
        <div><dt>Oldest data</dt><dd>{state.data.oldest ? shortDay(state.data.oldest) : "—"}</dd></div>
      </dl> : <p className="wa-hint">{state.error || "Loading…"}</p>}
    </Card>
    <Card title="Don't count my own visits">
      <p>Visits while you are signed in to the admin panel are never counted. To also skip this device when signed out, turn this on.</p>
      <button type="button" className="admin-button quiet" aria-pressed={ignored} onClick={toggle}>{ignored ? "This device is not counted · turn counting back on" : "Don't count this device"}</button>
    </Card>
    <Card title="Delete a visitor's data" hint="For a deletion request. Open the visitor from the Visitors tab, or paste their visitor ID.">
      <form className="wa-inline-controls" onSubmit={async event => { event.preventDefault(); if (await onForget(visitorId.trim())) setVisitorId(""); }}>
        <label>Visitor ID<input value={visitorId} onChange={event => setVisitorId(event.target.value)} maxLength={48} required /></label>
        <button type="submit" className="admin-button danger">Delete</button>
      </form>
    </Card>
  </div>;
}

export default function AnalyticsDashboard({ standalone = false, user }) {
  const [range, setRange] = useState("30d");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [filters, setFilters] = useState({});
  const [tab, setTab] = useState("overview");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const params = useMemo(() => ({ ...(custom.from && custom.to ? custom : { range }), ...filters }), [range, custom, filters]);
  const key = queryString(params);
  const state = useData("overview", params, revision);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const addFilter = (name, value) => { setFilters(current => ({ ...current, [name]: value })); setTab(current => current === "overview" ? "overview" : current); };
  const removeFilter = name => setFilters(current => { const next = { ...current }; delete next[name]; return next; });

  async function forget(visitorId) {
    if (!visitorId) return false;
    if (!window.confirm("Delete every visit, page view and click stored for this visitor? This cannot be undone.")) return false;
    setError("");
    try {
      const result = await request("web-analytics", "POST", { action: "forget-visitor", visitorId });
      setNotice("Deleted " + result.removed + " visits for this visitor.");
      refresh();
      return true;
    } catch (forgetError) { setError(forgetError.message); return false; }
  }

  const data = state.data;
  return <div className={"wa-root" + (standalone ? " standalone" : "")}>
    {standalone && <header className="wa-topbar">
      <a className="admin-brand" href="/admin"><img src="/assets/ovira-logo-192.webp" alt="" width="34" height="34" /> OVIRA <small>Analytics</small></a>
      <div className="wa-topbar-links">
        {user && <span className="wa-hint">{user.name || user.username}</span>}
        <a className="admin-button quiet" href="/admin">Admin panel</a>
      </div>
    </header>}
    <div className="wa-body">
      {standalone && <div className="wa-title"><p className="admin-kicker">PRIVATE · OWN DATA ONLY</p><h1>Website analytics</h1></div>}
      <div className="wa-toolbar">
        <div className="wa-segmented" role="group" aria-label="Date range">
          {ranges.map(([value, name]) => <button key={value} type="button" aria-pressed={!custom.from && range === value} onClick={() => { setCustom({ from: "", to: "" }); setRange(value); }}>{name}</button>)}
        </div>
        <form className="wa-inline-controls" onSubmit={event => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          if (values.from && values.to && values.from <= values.to) setCustom({ from: values.from, to: values.to });
        }}>
          <label>From<input type="date" name="from" defaultValue={custom.from} /></label>
          <label>To<input type="date" name="to" defaultValue={custom.to} /></label>
          <button type="submit" className="admin-button quiet">Apply</button>
        </form>
        <div className="wa-toolbar-actions">
          <button type="button" className="admin-button quiet" onClick={refresh}>{state.loading ? "Loading…" : "Refresh"}</button>
          <a className="admin-button quiet" href={"/api/admin/web-analytics-export?" + key}>Download CSV</a>
        </div>
      </div>
      {Object.keys(filters).length > 0 && <div className="wa-chips" aria-label="Active filters">
        {Object.entries(filters).map(([name, value]) => <button key={name} type="button" className="wa-chip active" onClick={() => removeFilter(name)}>
          {filterLabels[name]}: {name === "converted" ? "yes" : value} <span aria-hidden="true">×</span><span className="wa-sr"> remove filter</span></button>)}
        <button type="button" className="wa-chip" onClick={() => setFilters({})}>Clear all</button>
      </div>}
      {!filters.converted && <button type="button" className="wa-link" onClick={() => addFilter("converted", "1")}>Show only visits that sent an enquiry</button>}
      <nav className="wa-tabs" aria-label="Analytics sections">
        {tabs.map(([value, name]) => <button key={value} type="button" aria-current={tab === value ? "page" : undefined} onClick={() => setTab(value)}>{name}</button>)}
      </nav>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      {!data && state.loading && <p className="wa-hint">Loading analytics…</p>}
      {data && <div className={"wa-content" + (state.loading ? " is-loading" : "")}>
        <p className="wa-hint">{shortDay(data.range.from)} to {shortDay(data.range.to)} (India time), compared with the {data.range.span} days before.</p>
        {tab === "overview" && <Overview data={data} addFilter={addFilter} />}
        {tab === "acquisition" && <Acquisition data={data} addFilter={addFilter} />}
        {tab === "audience" && <Audience data={data} addFilter={addFilter} />}
        {tab === "behaviour" && <Behaviour data={data} />}
        {tab === "clicks" && <Clicks data={data} params={params} />}
        {tab === "visitors" && <Visitors params={params} revision={revision} onForget={forget} />}
        {tab === "live" && <Live data={data} onRefresh={refresh} />}
        {tab === "speed" && <Speed data={data} />}
        {tab === "privacy" && <Privacy onForget={forget} />}
      </div>}
    </div>
  </div>;
}
