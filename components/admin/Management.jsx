"use client";

import { useEffect, useState } from "react";
import { dateLabel } from "../../lib/content.mjs";
import { allowedStatuses } from "./Posts";
import { readResult, request } from "./request";

const emptyMyth = { myth: "", fact: "", more: "", status: "Draft", position: 0 };
const emptyTestimonial = { name: "", content: "", details: "", profileImage: "", status: "Draft", position: 0, consentBy: "", consentDate: "" };
const emptySlide = { image: "", alt: "", caption: "", enabled: true, position: 0 };
const toFormObject = form => Object.fromEntries(new FormData(form));

// Image chooser: pick an uploaded image from the library, type a site image path, or upload a new one.
export function ImageField({ label, value, onChange, onUploaded }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(value || "");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [library, setLibrary] = useState(null);

  useEffect(() => {
    if (!file) {
      setPreview(value || "");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, value]);

  async function upload() {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/admin/media", { method: "POST", body: form });
      const result = await readResult(response, "Image upload failed.");
      onChange(result.data.url);
      onUploaded?.(result.data);
      setFile(null);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  async function openLibrary() {
    if (library) { setLibrary(null); return; }
    setError("");
    try { setLibrary(await request("media")); } catch (loadError) { setError(loadError.message); }
  }

  return <div className="admin-image-field">
    <label>{label}<input value={value || ""} maxLength={500} placeholder="/assets/image.webp or choose from the library" onChange={event => { onChange(event.target.value); setFile(null); }} /></label>
    <div className="admin-image-actions">
      <button type="button" className="admin-button quiet" onClick={openLibrary}>{library ? "Close library" : "Choose from library"}</button>
      {value && <button type="button" className="admin-button quiet" onClick={() => onChange("")}>Remove image</button>}
    </div>
    {library && <div className="admin-library-picker" role="listbox" aria-label="Uploaded images">
      {library.map(item => <button type="button" role="option" aria-selected={value === "/media/" + item.id} key={item.id}
        onClick={() => { onChange("/media/" + item.id); setLibrary(null); }}>
        <img src={"/media/" + item.id} alt="" loading="lazy" /><span>{item.fileName}</span>
      </button>)}
      {!library.length && <p>No uploaded images yet. Upload one below.</p>}
    </div>}
    <label>Or upload a JPG, PNG, or WebP (4 MB max)<input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={event => { setError(""); setFile(event.target.files?.[0] || null); event.target.value = ""; }} /></label>
    {preview && <img className="admin-image-preview" src={preview} alt="Selected image preview" />}
    {file && <button className="admin-button quiet" type="button" disabled={uploading} onClick={upload}>{uploading ? "Uploading…" : "Upload selected image"}</button>}
    {error && <p className="admin-error" role="alert">{error}</p>}
  </div>;
}

function SearchBox({ label, query, setQuery, placeholder }) {
  return <label className="admin-search">{label}<input type="search" value={query} placeholder={placeholder} onChange={event => setQuery(event.target.value)} /></label>;
}

// Move up / move down buttons that save the new order straight away.
function OrderButtons({ items, index, type, reorder }) {
  if (!reorder) return null;
  const move = offset => {
    const ids = items.map(item => item.id);
    [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
    void reorder(type, ids);
  };
  return <span className="admin-order">
    <button type="button" className="admin-button quiet" aria-label="Move up" disabled={index === 0} onClick={() => move(-1)}>↑</button>
    <button type="button" className="admin-button quiet" aria-label="Move down" disabled={index === items.length - 1} onClick={() => move(1)}>↓</button>
  </span>;
}

const editable = (item, canPublish) => canPublish || ["Draft", "Needs Review"].includes(item.status);

export function MythManager({ items, save, remove, reorder, canPublish, canDelete }) {
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const term = query.toLowerCase();
  const matches = items.filter(item => [item.myth, item.fact, item.status].join(" ").toLowerCase().includes(term));
  return <>
    <div className="admin-toolbar">
      <SearchBox label="Search myths & facts" query={query} setQuery={setQuery} placeholder="Search myth or fact" />
      <button className="admin-button primary" type="button" onClick={() => setEditing({ ...emptyMyth, position: items.length })}>Add myth &amp; fact</button>
    </div>
    {editing && <MythForm key={editing.id || "new"} item={editing} canPublish={canPublish} save={async values => { const result = await save(values); if (result) setEditing(null); return result; }} close={() => setEditing(null)} />}
    <div className="admin-list">
      {matches.map(item => <div className="admin-post-row" key={item.id}>
        <div className="admin-record-name"><strong>{item.myth}</strong><small>{item.status}</small><p>{item.fact}</p></div>
        <div className="admin-post-actions">
          {!term && <OrderButtons items={items} index={items.indexOf(item)} type="myths" reorder={canPublish ? reorder : null} />}
          {editable(item, canPublish) && <button type="button" className="admin-button quiet" onClick={() => setEditing(item)}>Edit</button>}
          {canDelete && <button type="button" className="admin-button danger" onClick={() => remove("myths", item.id, "myth & fact")}>Delete</button>}
        </div>
      </div>)}
      {!matches.length && <p className="admin-panel">{items.length ? "No entries match your search." : "Add a myth and fact to publish this section."}</p>}
    </div>
  </>;
}

function MythForm({ item, save, close, canPublish }) {
  return <form className="admin-panel admin-editor" onSubmit={event => { event.preventDefault(); void save({ ...toFormObject(event.currentTarget), position: item.position, id: item.id || "", updatedAt: item.updatedAt || "" }); }}>
    <div className="admin-editor-top"><h2>{item.id ? "Edit myth & fact" : "Add myth & fact"}</h2><button className="admin-button quiet" type="button" onClick={close}>Close editor</button></div>
    <label>Myth<input name="myth" defaultValue={item.myth} required /></label>
    <label>Fact<textarea name="fact" defaultValue={item.fact} rows={3} required /></label>
    <label>Short explanation (optional)<textarea name="more" defaultValue={item.more} rows={4} /></label>
    <label>Status<select name="status" defaultValue={item.status || "Draft"}>{allowedStatuses(canPublish, item.status).map(value => <option key={value}>{value}</option>)}</select></label>
    <button className="admin-button primary" type="submit">Save entry</button>
  </form>;
}

export function TestimonialManager({ items, save, remove, reorder, canPublish, canDelete }) {
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const term = query.toLowerCase();
  const matches = items.filter(item => [item.name, item.content, item.details, item.status].join(" ").toLowerCase().includes(term));
  return <>
    <div className="admin-toolbar">
      <SearchBox label="Search testimonials" query={query} setQuery={setQuery} placeholder="Name or testimonial" />
      <button className="admin-button primary" type="button" onClick={() => setEditing({ ...emptyTestimonial, position: items.length })}>Add testimonial</button>
    </div>
    <p className="admin-hint">Only publish real words from a real person who agreed in writing. Record who agreed and when.</p>
    {editing && <TestimonialForm key={editing.id || "new"} item={editing} canPublish={canPublish} save={async values => { const result = await save(values); if (result) setEditing(null); return result; }} close={() => setEditing(null)} />}
    <div className="admin-list">
      {matches.map(item => <div className="admin-post-row" key={item.id}>
        <div className="admin-record-name"><strong>{item.name}</strong><small>{item.status}{item.consentDate ? " · Permission " + dateLabel(item.consentDate) : " · No permission recorded"}</small><p>{item.content}</p></div>
        <div className="admin-post-actions">
          {!term && <OrderButtons items={items} index={items.indexOf(item)} type="testimonials" reorder={canPublish ? reorder : null} />}
          {editable(item, canPublish) && <button type="button" className="admin-button quiet" onClick={() => setEditing(item)}>Edit</button>}
          {canDelete && <button type="button" className="admin-button danger" onClick={() => remove("testimonials", item.id, "testimonial")}>Delete</button>}
        </div>
      </div>)}
      {!matches.length && <p className="admin-panel">{items.length ? "No testimonials match your search." : "No testimonials are published yet."}</p>}
    </div>
  </>;
}

function TestimonialForm({ item, save, close, canPublish }) {
  const [profileImage, setProfileImage] = useState(item.profileImage || "");
  return <form className="admin-panel admin-editor" onSubmit={event => {
    event.preventDefault();
    void save({ ...toFormObject(event.currentTarget), profileImage, position: item.position, id: item.id || "", updatedAt: item.updatedAt || "" });
  }}>
    <div className="admin-editor-top"><h2>{item.id ? "Edit testimonial" : "Add testimonial"}</h2><button className="admin-button quiet" type="button" onClick={close}>Close editor</button></div>
    <label>Person’s name<input name="name" defaultValue={item.name} required /></label>
    <label>Testimonial<textarea name="content" defaultValue={item.content} rows={4} required /></label>
    <label>Role or description<input name="details" defaultValue={item.details} /></label>
    <ImageField label="Profile image" value={profileImage} onChange={setProfileImage} />
    <div className="admin-editor-fields">
      <label>Permission given by<input name="consentBy" defaultValue={item.consentBy} maxLength={120} placeholder="Name of the person who agreed" /></label>
      <label>Permission date<input name="consentDate" type="date" defaultValue={item.consentDate} /></label>
      <label>Status<select name="status" defaultValue={item.status || "Draft"}>{allowedStatuses(canPublish, item.status).map(value => <option key={value}>{value}</option>)}</select></label>
    </div>
    <button className="admin-button primary" type="submit">Save testimonial</button>
  </form>;
}

export function BannerManager({ slides, save, remove, reorder, refresh }) {
  const [editing, setEditing] = useState(null);
  return <>
    <div className="admin-toolbar">
      <p>The photos that rotate at the top of the homepage. Changes go live when saved.</p>
      <button className="admin-button primary" type="button" onClick={() => setEditing({ ...emptySlide, position: slides.length })}>Add slide</button>
    </div>
    {editing && <SlideForm key={editing.id || "new"} item={editing} save={async values => { const result = await save(values); if (result) setEditing(null); return result; }} close={() => setEditing(null)} refresh={refresh} />}
    <div className="admin-media-grid">
      {slides.map((slide, index) => <article className="admin-media-card" key={slide.id}>
        <img src={slide.image} alt={slide.alt} />
        <div><strong>{slide.caption}</strong><small>{slide.enabled ? "Shown" : "Hidden"} · Position {index + 1}</small></div>
        <div className="admin-post-actions">
          <OrderButtons items={slides} index={index} type="banners" reorder={reorder} />
          <button className="admin-button quiet" type="button" onClick={() => setEditing(slide)}>Edit</button>
          <button className="admin-button danger" type="button" onClick={() => remove("banners", slide.id, "slide")}>Delete</button>
        </div>
      </article>)}
      {!slides.length && <p className="admin-panel">No slides are configured yet.</p>}
    </div>
  </>;
}

function SlideForm({ item, save, close, refresh }) {
  const [image, setImage] = useState(item.image || "");
  return <form className="admin-panel admin-editor" onSubmit={event => {
    event.preventDefault();
    void save({ ...toFormObject(event.currentTarget), image, position: item.position, enabled: event.currentTarget.elements.enabled.checked, id: item.id || "", updatedAt: item.updatedAt || "" });
  }}>
    <div className="admin-editor-top"><h2>{item.id ? "Edit slide" : "Add slide"}</h2><button className="admin-button quiet" type="button" onClick={close}>Close editor</button></div>
    <ImageField label="Slide image" value={image} onChange={setImage} onUploaded={refresh} />
    <label>Accessible image description<input name="alt" defaultValue={item.alt} required /></label>
    <label>Caption<input name="caption" defaultValue={item.caption} required /></label>
    <label className="admin-checkbox"><input type="checkbox" name="enabled" defaultChecked={item.enabled ?? true} /> Show this slide</label>
    <button className="admin-button primary" type="submit">Save slide</button>
  </form>;
}

export function MediaManager({ items, remove, refresh, canDelete }) {
  return <>
    <div className="admin-panel admin-media-upload">
      <h2>Upload an image</h2>
      <p>Use JPG, PNG, or WebP images up to 4 MB. Uploaded images are public, so never upload patient documents or reports.</p>
      <ImageField label="Image" value="" onChange={() => {}} onUploaded={refresh} />
    </div>
    <div className="admin-media-grid">
      {items.map(item => <article className="admin-media-card" key={item.id}>
        <img src={"/media/" + item.id} alt={item.fileName} loading="lazy" />
        <div><strong>{item.fileName}</strong><small>{Math.ceil(item.size / 1024)} KB · {dateLabel(item.createdAt)}</small></div>
        {canDelete && <button className="admin-button danger" type="button" onClick={() => remove("media", item.id, "image")}>Delete</button>}
      </article>)}
      {!items.length && <p className="admin-panel">No uploaded images yet.</p>}
    </div>
  </>;
}

export function ContactEditor({ contact, save }) {
  return <form className="admin-panel admin-contact" onSubmit={event => {
    event.preventDefault();
    void save({ ...toFormObject(event.currentTarget), updatedAt: contact.updatedAt || "" });
  }}>
    <p>These details appear on every page. New enquiries go to this phone, WhatsApp and email, so only the owner can change them.
      Every change is logged{" "}and, when email alerts are set up, emailed to you.</p>
    <label>Company name<input name="companyName" defaultValue={contact.companyName} required /></label>
    <label>Full address<textarea name="address" defaultValue={contact.address} rows={4} required /></label>
    <div className="admin-editor-fields">
      <label>Phone number<input name="phone" type="tel" defaultValue={contact.phone} maxLength={40} required /></label>
      <label>WhatsApp number<input name="whatsapp" type="tel" defaultValue={contact.whatsapp} maxLength={40} required /><small>Include the country code.</small></label>
      <label>Email address<input name="email" type="email" defaultValue={contact.email} maxLength={254} required /></label>
      <label>Google Maps link (optional)<input name="mapsUrl" type="url" defaultValue={contact.mapsUrl} maxLength={500} placeholder="https://maps.google.com/…" /></label>
    </div>
    <label>Your password<input name="password" type="password" autoComplete="current-password" required /><small>Needed to confirm this change.</small></label>
    <button className="admin-button primary" type="submit">Save contact information</button>
  </form>;
}

export function SocialManager({ items, save, remove, reorder }) {
  const [editing, setEditing] = useState(null);
  return <>
    <div className="admin-toolbar">
      <p>Only enabled links with valid web addresses are shown on the public website.</p>
      <button className="admin-button primary" type="button" onClick={() => setEditing({ platform: "", url: "", enabled: true, position: items.length })}>Add social link</button>
    </div>
    {editing && <form className="admin-panel admin-editor" onSubmit={event => {
      event.preventDefault();
      void save({ ...toFormObject(event.currentTarget), position: editing.position, enabled: event.currentTarget.elements.enabled.checked, id: editing.id || "", updatedAt: editing.updatedAt || "" }).then(result => { if (result) setEditing(null); });
    }}>
      <div className="admin-editor-top"><h2>{editing.id ? "Edit social link" : "Add social link"}</h2><button className="admin-button quiet" type="button" onClick={() => setEditing(null)}>Close editor</button></div>
      <label>Platform<input name="platform" defaultValue={editing.platform} maxLength={50} placeholder="Instagram" required /></label>
      <label>Link<input name="url" type="url" defaultValue={editing.url} maxLength={500} placeholder="https://…" /></label>
      <label className="admin-checkbox"><input type="checkbox" name="enabled" defaultChecked={editing.enabled} /> Enable this link</label>
      <button className="admin-button primary" type="submit">Save social link</button>
    </form>}
    <div className="admin-list">
      {items.map((item, index) => <div className="admin-post-row" key={item.id}>
        <div className="admin-record-name"><strong>{item.platform}</strong><small>{item.enabled ? "Enabled" : "Disabled"} · {item.url}</small></div>
        <div className="admin-post-actions">
          <OrderButtons items={items} index={index} type="socials" reorder={reorder} />
          <button className="admin-button quiet" type="button" onClick={() => setEditing(item)}>Edit</button>
          <button className="admin-button danger" type="button" onClick={() => remove("socials", item.id, "social link")}>Delete</button>
        </div>
      </div>)}
      {!items.length && <p className="admin-panel">Add a social link when you are ready.</p>}
    </div>
  </>;
}
