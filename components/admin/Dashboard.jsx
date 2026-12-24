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
import AnalyticsDashboard from "../analytics/AnalyticsDashboard";
import InstallApp from "./InstallApp";
import { CallingSettings, RolesPage } from "./Access";
import StaffPhones from "./StaffPhones";
import { Account, AuditLog, Loading, Overview, PartnerPortal, Reports, Settings, Users, useResource } from "./People";

// Menu entries and the permission each needs. The server enforces the same rules.
const groups = [
  { title: "Workspace", items: [["desk", "New enquiries", "desk", "☏"], ["today", "Today", "", "☀"], ["analytics", "Dashboard", "dashboard.view", "⌂"], ["reports", "Reports", "reports.view", "▥"], ["visitors", "Website analytics", "webanalytics.view", "◔"]] },
  { title: "Enquiries", items: [["leads", "All enquiries", "leads", "↗"], ["add", "Add enquiry", "addOnly", "+"], ["partner", "My referrals", "partner.portal", "↗"]] },
  { title: "Website content", items: [["blogs", "Blogs", "content.edit", "▤"], ["myths", "Myths & Facts", "content.edit", "?"],
    ["testimonials", "Testimonials", "content.edit", "♡"], ["banners", "Homepage banners", "content.publish", "▧"],
    ["media", "Media library", "content.edit", "▧"], ["socials", "Social links", "content.publish", "◎"], ["contact", "Contact information", "contact.edit", "✉"]] },
  { title: "Administration", items: [["users", "Staff", "users.manage", "◉"], ["phones", "Staff phones", "users.manage", "▯"], ["roles", "Access by person", "ownerOnly", "⚿"],
    ["calling", "WhatsApp & email", "settings.manage", "✆"], ["audit", "Activity log", "audit.view", "≡"], ["settings", "Settings", "settings.manage", "⚙"]] },
  { title: "You", items: [["account", "My account", "", "◉"]] },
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

export default function Dashboard({ user, portal: portalKey }) {
  const portal = portals[portalKey];
  const [alerts, seen] = useEnquiryAlerts(handlesEnquiries(user));
  const visibleGroups = groups.map(group => ({
    ...group, items: group.items.filter(([key, , permission]) => allowed(user, permission)),
  })).filter(group => group.items.length);

  const first = visibleGroups[0].items[0][0];
  const [tab, setTab] = useState(first);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [focus, setFocus] = useState(null);
  const [accessFor, setAccessFor] = useState("");
  const titles = Object.fromEntries(groups.flatMap(group => group.items.map(([key, label]) => [key, label])));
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
        {visibleGroups.map(group => <section key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map(([key, label, , icon]) => <button type="button" key={key} className={tab === key ? "active" : ""}
            aria-current={tab === key ? "page" : undefined} onClick={() => open(key)}>
            <span aria-hidden="true">{icon}</span>{label}{key === "desk" && alerts.waiting > 0 && <b className="admin-badge">{alerts.waiting}<span className="visually-hidden"> waiting for a call</span></b>}
          </button>)}
        </section>)}
      </nav>
      <div className="admin-sidebar-profile">
        <span className="admin-profile-avatar" aria-hidden="true">{(user.name || user.username).slice(0, 1).toUpperCase()}</span>
        <span><strong>{user.name || user.username}</strong><small>{roleLabels[user.role]}{user.organization ? " · " + user.organization : ""}</small></span>
      </div>
      <InstallApp path={portal.path} name={portal.app} />
      <a className="admin-sidebar-site" href="/admin/app">Get the apps ↗</a>
      {portalFor(user) === "/admin" && <a className="admin-sidebar-site" href={portal.other.path === "/staff" ? "/staff" : "/admin"}>{portal.other.path === "/staff" ? "Open the staff portal ↗" : "Open the admin portal ↗"}</a>}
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
      <div className="admin-workspace" key={tab}>
        {tab === "desk" && <Desk path={portal.path} waiting={alerts.waiting} onOpenLead={lead => { open("leads"); setFocus(lead); }} />}
        {tab === "today" && <Today user={user} onNavigate={open} onOpenLead={lead => { open("leads"); setFocus(lead); }} />}
        {tab === "analytics" && <OverviewPage onNavigate={open} />}
        {tab === "reports" && <Reports />}
        {tab === "visitors" && <><p className="admin-hint">Also opens full-screen at <a href="/analytics">/analytics</a> with the same login.</p><AnalyticsDashboard /></>}
        {tab === "leads" && <Leads key={focus?.id || "all"} permissions={permissions} focus={focus} />}
        {tab === "add" && <AddEnquiry />}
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
