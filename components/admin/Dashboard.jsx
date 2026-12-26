"use client";

import { useState } from "react";
import { can, handlesEnquiries, portalFor, roleLabels } from "../../lib/roles.mjs";
import { request } from "./request";
import Leads, { AddEnquiry } from "./Leads";
import Posts from "./Posts";
import { BannerManager, ContactEditor, MediaManager, MythManager, SocialManager, TestimonialManager } from "./Management";
import Today from "./Today";
import Desk from "./Desk";
import { stopAlerts, useEnquiryAlerts } from "./Alerts";
import { portals } from "./portals";
import MySpace, { StaffPages, spaceGroups, spaceItems, useDueReminder } from "./MySpace";
import Visits from "./Visits";
import BrowseHistory from "./BrowseHistory";
import AnalyticsDashboard from "../analytics/AnalyticsDashboard";
import InstallApp from "./InstallApp";
import { CallingSettings, RolesPage } from "./Access";
import StaffPhones from "./StaffPhones";
import { Account, AuditLog, Loading, Overview, PartnerPortal, Reports, Settings, Users, useResource } from "./People";

// Menu entries and the permission each needs. The server enforces the same rules. A folded group
// stays closed until it is opened or one of its pages is showing.
const groups = [
  { title: "Home", items: [["today", "Today", "", "☀"], ["analytics", "Dashboard", "dashboard.view", "⌂"], ["reports", "Reports", "reports.view", "▥"]] },
  { title: "Leads", items: [["desk", "New enquiries", "desk", "☏"], ["leads", "All enquiries", "leads", "↗"], ["add", "Add enquiry", "addOnly", "+"],
    ["visits", "Appointments", "desk", "▦"], ["partner", "My referrals", "partner.portal", "↗"]] },
  { title: "Team", items: [["users", "Staff", "users.manage", "◉"], ["roles", "Access by person", "ownerOnly", "⚿"], ["staffpages", "Staff pages & tasks", "users.manage", "☑"]] },
  { title: "Tablets", items: [["phones", "Staff phones", "users.manage", "▯"], ["history", "Search history", "users.manage", "⌕"]] },
  { title: "Website", folded: true, items: [["visitors", "Website analytics", "webanalytics.view", "◔"], ["blogs", "Blogs", "content.edit", "▤"], ["myths", "Myths & Facts", "content.edit", "?"],
    ["testimonials", "Testimonials", "content.edit", "♡"], ["banners", "Homepage banners", "content.publish", "▧"],
    ["media", "Media library", "content.edit", "▧"], ["socials", "Social links", "content.publish", "◎"], ["contact", "Contact information", "contact.edit", "✉"]] },
  { title: "Settings", folded: true, items: [["calling", "WhatsApp & email", "settings.manage", "✆"], ["audit", "Activity log", "audit.view", "≡"], ["settings", "Settings", "settings.manage", "⚙"],
    ["account", "My account", "", "◉"]] },
];

function allowed(user, permission) {
  if (!permission) return true;
  if (permission === "ownerOnly") return user.role === "owner";
  if (permission === "desk") return handlesEnquiries(user);
  if (permission === "leads") return can(user, "leads.viewAll") || can(user, "leads.viewAssigned");
  // Data-entry staff add enquiries but cannot browse them.
  if (permission === "addOnly") return can(user, "leads.add") && !(can(user, "leads.viewAll") || can(user, "leads.viewAssigned"));
  return can(user, permission);
}

function ContentPage({ tab, user, onNotice, onError }) {
  const [revision, setRevision] = useState(0);
  const state = useResource(tab, revision);
  const refresh = () => setRevision(value => value + 1);
  const canPublish = can(user, "content.publish");
  const canDelete = can(user, "content.delete");

  async function save(values) {
    onError("");
    onNotice("");
    try {
      const result = await request(tab, values.id ? "PATCH" : "POST", values);
      onNotice(values.status === "Needs Review" ? "Sent for review." : "Saved.");
      refresh();
      return result;
    } catch (saveError) {
      onError(saveError.message);
      return false;
    }
  }
  async function remove(resource, id, label) {
    if (!window.confirm("Delete this " + label + "? This cannot be undone.")) return false;
    onError("");
    try {
      await request(resource, "DELETE", { id });
      onNotice("Deleted.");
      refresh();
      return true;
    } catch (removeError) {
      onError(removeError.message);
      return false;
    }
  }
  async function reorder(type, ids) {
    onError("");
    try { await request("reorder", "POST", { type, ids }); refresh(); }
    catch (orderError) { onError(orderError.message); }
  }

  return <Loading state={state} label={tab}>{data => <>
    {tab === "blogs" && <Posts posts={data} save={save} remove={remove} canPublish={canPublish} canDelete={canDelete} />}
    {tab === "myths" && <MythManager items={data} save={save} remove={remove} reorder={reorder} canPublish={canPublish} canDelete={canDelete} />}
    {tab === "testimonials" && <TestimonialManager items={data} save={save} remove={remove} reorder={reorder} canPublish={canPublish} canDelete={canDelete} />}
    {tab === "banners" && <BannerManager slides={data} save={save} remove={remove} reorder={reorder} refresh={refresh} />}
    {tab === "media" && <MediaManager items={data} remove={remove} refresh={refresh} canDelete={canDelete} />}
    {tab === "socials" && <SocialManager items={data} save={save} remove={remove} reorder={reorder} />}
    {tab === "contact" && <ContactEditor key={data.updatedAt} contact={data} save={async values => {
      onError("");
      onNotice("");
      try { await request("contact", "PATCH", values); onNotice("Contact information saved."); refresh(); return true; }
      catch (saveError) { onError(saveError.message); return false; }
    }} />}
  </>}</Loading>;
}

function OverviewPage({ onNavigate }) {
  const state = useResource("analytics");
  return <Loading state={state} label="dashboard">{data => <Overview data={data} onNavigate={onNavigate} />}</Loading>;
}

// `person` is the address name on a page at /staff/name; `own` says it is the signed-in person's.
export default function Dashboard({ user, portal: portalKey, person = "", own = false }) {
  const portal = portals[portalKey];
  // App-only people, and the owner looking at somebody's page, see that page and nothing else.
  const pageOnly = Boolean(person) && (!own || (user.permissions || []).includes("app.only"));
  const [alerts, seen] = useEnquiryAlerts(!pageOnly && handlesEnquiries(user));
  const reminder = useDueReminder(person && own ? person : "");
  const roleGroups = pageOnly ? [] : groups.map(group => ({
    ...group, items: group.items.filter(([key, , permission]) => key === "staffpages" ? !person && user.role === "owner" : allowed(user, permission)),
  })).filter(group => group.items.length);
  // Groups with the same name, such as the two "Home" ones on a personal page, become one.
  const visibleGroups = (person ? [...spaceGroups, ...roleGroups] : roleGroups).reduce((list, group) => {
    const same = list.find(item => item.title === group.title);
    if (same) same.items = [...same.items, ...group.items];
    else list.push({ ...group });
    return list;
  }, []);
  // Home and the leads come first, on every page.
  visibleGroups.sort((a, b) => (b.title === "Home") - (a.title === "Home") || (b.title === "Leads") - (a.title === "Leads"));

  // People who answer new enquiries still land on them; everyone else starts at their own home.
  // The office lands on new enquiries, everyone else on the first page they have.
  const roleKeys = roleGroups.flatMap(group => group.items.map(([key]) => key));
  const usual = roleKeys.includes("desk") ? "desk" : roleKeys[0], first = person && usual !== "desk" ? "home" : usual;
  const [tab, setTab] = useState(first);
  const [unfolded, setUnfolded] = useState([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [focus, setFocus] = useState(null);
  const [accessFor, setAccessFor] = useState("");
  const titles = Object.fromEntries([...spaceGroups, ...groups].flatMap(group => group.items.map(([key, label]) => [key, label])));
  const permissions = {
    viewAll: can(user, "leads.viewAll"), assign: can(user, "leads.assign"), add: can(user, "leads.add"),
    import: can(user, "leads.import"), export: can(user, "leads.export"), remove: can(user, "leads.delete"),
  };

  async function logout() {
    await stopAlerts(portal.path);
    try {
      await request("session", "DELETE");
    } finally {
      window.location.assign(portal.path);
    }
  }

  function open(key) {
    setFocus(null);
    setTab(key);
    setNotice("");
    setError("");
    setMenuOpen(false);
    if (key === "desk") seen();
  }

  return <div className="admin-app">
    <aside className={"admin-sidebar" + (menuOpen ? " open" : "")}>
      <a className="admin-brand" href={portal.path}><img src="/assets/ovira-logo-192.webp" alt="" width="38" height="38" /> OVIRA <small>{user.role === "partner" ? "Partners" : portal.name}</small></a>
      <button type="button" className="admin-menu-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}>{menuOpen ? "Close menu" : "Menu"}</button>
      <nav className="admin-side-nav" aria-label={portal.name}>
        {visibleGroups.map(group => {
          const shown = !group.folded || unfolded.includes(group.title) || group.items.some(([key]) => key === tab);
          return <section key={group.title}>
            <h2>{group.folded ? <button type="button" className="admin-fold" aria-expanded={shown}
              onClick={() => setUnfolded(list => list.includes(group.title) ? list.filter(title => title !== group.title) : [...list, group.title])}>{group.title}</button> : group.title}</h2>
            {shown && group.items.map(([key, label, , icon]) => <button type="button" key={key} className={tab === key ? "active" : ""}
              aria-current={tab === key ? "page" : undefined} onClick={() => open(key)}>
              <span aria-hidden="true">{icon}</span>{label}{key === "desk" && alerts.waiting > 0 && <b className="admin-badge">{alerts.waiting}<span className="visually-hidden"> waiting for a call</span></b>}
            </button>)}
          </section>;
        })}
      </nav>
      <div className="admin-sidebar-profile">
        <span className="admin-profile-avatar" aria-hidden="true">{(user.name || user.username).slice(0, 1).toUpperCase()}</span>
        <span><strong>{user.name || user.username}</strong><small>{roleLabels[user.role]}{user.organization ? " · " + user.organization : ""}</small></span>
      </div>
      {own && (user.permissions || []).includes("app.only") && <a className="admin-sidebar-site" href="/work">My clients and calls dashboard →</a>}
      {!pageOnly && <InstallApp path={portal.path} name={portal.app} />}
      {!pageOnly && <a className="admin-sidebar-site" href="/admin/app">Get the apps ↗</a>}
      {portalFor(user) === "/admin" && user.role !== "owner" && <a className="admin-sidebar-site" href={portalKey === "admin" ? "/staff" : "/admin"}>{portalKey === "admin" ? "Open my staff page ↗" : "Open the admin portal ↗"}</a>}
      {person && user.role === "owner" && <a className="admin-sidebar-site" href="/admin">← Back to the admin portal</a>}
      <button type="button" className="admin-sidebar-logout" onClick={logout}>Sign out</button>
      {user.role !== "partner" && <a className="admin-sidebar-site" href="/">View website ↗</a>}
    </aside>

    <main className="admin-main">
      <header className="admin-page-header">
        <div><p className="admin-kicker">OVIRA · {roleLabels[user.role].toUpperCase()}</p><h1>{titles[tab]}</h1></div>
      </header>
      {alerts.signedOut && <p className="admin-error" role="alert">You were signed out. <a href={portal.path}>Sign in again</a> to see new enquiries.</p>}
      {alerts.fresh && <p className="admin-notice desk-new" role="alert"><strong>New enquiry.</strong> A client filled in the form. <button type="button" className="admin-button primary" onClick={() => open("desk")}>Open</button></p>}
      {error && <p className="admin-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {reminder && <p className="admin-notice" role="alert"><strong>Reminder:</strong> {reminder} <button type="button" className="admin-button quiet" onClick={() => open("reminders")}>Show</button></p>}
      <div className="admin-workspace" key={tab}>
        {spaceItems.some(([key]) => key === tab) && <MySpace section={tab} person={own ? "" : person} go={open} />}
        {tab === "staffpages" && <StaffPages />}
        {tab === "desk" && <Desk path={portal.path} waiting={alerts.waiting} onOpenLead={lead => { open("leads"); setFocus(lead); }} />}
        {tab === "today" && <Today user={user} onNavigate={open} onOpenLead={lead => { open("leads"); setFocus(lead); }} />}
        {tab === "analytics" && <OverviewPage onNavigate={open} />}
        {tab === "reports" && <Reports />}
        {tab === "visitors" && <><p className="admin-hint">Also opens full-screen at <a href="/analytics">/analytics</a> with the same login.</p><AnalyticsDashboard /></>}
        {tab === "leads" && <Leads key={focus?.id || "all"} permissions={permissions} focus={focus} />}
        {tab === "add" && <AddEnquiry />}
        {tab === "visits" && <Visits onOpenLead={lead => { open("leads"); setFocus(lead); }} />}
        {tab === "history" && <BrowseHistory />}
        {tab === "partner" && <PartnerPortal />}
        {["blogs", "myths", "testimonials", "banners", "media", "socials", "contact"].includes(tab) &&
          <ContentPage tab={tab} user={user} onNotice={setNotice} onError={setError} />}
        {tab === "users" && <Users me={user} onOpenAccess={id => { open("roles"); setAccessFor(id); }} />}
        {tab === "roles" && <RolesPage personId={accessFor} onPersonChange={setAccessFor} />}
        {tab === "phones" && <StaffPhones user={user} />}
        {tab === "calling" && <CallingSettings />}
        {tab === "audit" && <AuditLog />}
        {tab === "settings" && <Settings />}
        {tab === "account" && <Account user={user} />}
      </div>
      <footer className="admin-main-footer"><span>{portal.app}</span><span>Every view, call, change and export is recorded in the activity log.</span></footer>
    </main>
  </div>;
}
