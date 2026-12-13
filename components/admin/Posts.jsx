"use client";

import { useRef, useState } from "react";
import { dateLabel, istInputToIso, isoToIstInput, postStatuses } from "../../lib/content.mjs";
import ArticleText from "../ArticleText";
import { ImageField } from "./Management";
import { readResult } from "./request";

const blank = {
  id: "", title: "", slug: "", category: "", description: "", intro: "", sections: [],
  featuredImage: "", author: "OVIRA", status: "Draft", seoTitle: "", metaDescription: "",
};
// Data-entry staff save drafts or send work for review; managers and the owner publish.
export const allowedStatuses = (canPublish, current) => canPublish ? postStatuses :
  postStatuses.filter(status => ["Draft", "Needs Review"].includes(status) || status === current);
const makeSlug = title => title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const parsePoints = text => {
  const markers = [...text.matchAll(/(^|\s)(\d+)\.\s+/g)].map(match => ({
    number: Number(match[2]),
    start: match.index + match[1].length,
    contentStart: match.index + match[0].length,
  }));
  const firstIndex = markers.findIndex((marker, index) =>
    marker.number === 1 && (
      markers[index + 1]?.number === 2 || marker.start === 0 || text.slice(0, marker.start).endsWith("\n")
    ));
  if (firstIndex < 0) return { intro: text, points: [] };
  const listMarkers = [];
  let expected = 1;
  for (const marker of markers.slice(firstIndex)) {
    if (marker.number !== expected) break;
    listMarkers.push(marker);
    expected++;
  }
  return {
    intro: text.slice(0, listMarkers[0].start).trim(),
    points: listMarkers.map((marker, index) =>
      text.slice(marker.contentStart, listMarkers[index + 1]?.start ?? text.length).trim()),
  };
};
// Numbers each run of consecutive numbered paragraphs 1, 2, 3… so a point converted next to an
// existing one continues the list instead of starting a second "1." that breaks it.
const renumberPoints = text => {
  let next = 1;
  return text.split(/\n{2,}/).map(paragraph => {
    const match = paragraph.match(/^\s*\d+\.\s+/);
    if (!match) {
      next = 1;
      return paragraph;
    }
    return `${next++}. ` + paragraph.slice(match[0].length);
  }).join("\n\n");
};
const formatPoints = (intro, points) => [
  intro.trim(),
  ...points.map(point => point.trim()).filter(Boolean).map((point, index) => `${index + 1}. ${point}`),
].filter(Boolean).join("\n\n");

function Editor({ post, save, close, canPublish }) {
  const [draft, setDraft] = useState({ ...blank, ...post, publishAt: isoToIstInput(post.publishedAt || "") });
  const [editingSlug, setEditingSlug] = useState(Boolean(post.id));
  const [preview, setPreview] = useState(false);
  const [documentFile, setDocumentFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [contentMode, setContentMode] = useState("text");
  const [pointIntro, setPointIntro] = useState("");
  const [points, setPoints] = useState([]);
  const [hasSelectedText, setHasSelectedText] = useState(false);
  const articleTextRef = useRef(null);

  function field(event) {
    const { name, value } = event.target;
    setDraft(current => ({ ...current, [name]: value, ...(name === "title" && !editingSlug ? { slug: makeSlug(value) } : {}) }));
  }

  function section(index, part, value) {
    setDraft(current => ({ ...current, sections: current.sections.map((entry, i) =>
      i === index ? entry.map((text, j) => j === part ? value : text) : entry
    ) }));
  }

  async function submit(event) {
    event.preventDefault();
    const result = await save({
      ...draft,
      publishAt: draft.publishAt ? istInputToIso(draft.publishAt) : "",
      intro: contentMode === "points" ? formatPoints(pointIntro, points) : draft.intro,
    });
    if (result) close();
  }

  function changeContentMode(mode) {
    if (mode === contentMode) return;
    if (mode === "points") {
      const parsed = parsePoints(draft.intro);
      setPointIntro(parsed.intro);
      setPoints(parsed.points.length ? parsed.points : [""]);
    } else {
      setDraft(current => ({ ...current, intro: formatPoints(pointIntro, points) }));
    }
    setContentMode(mode);
  }

  function convertSelectionToPoint() {
    const textarea = articleTextRef.current;
    if (!textarea || textarea.selectionStart === textarea.selectionEnd) return;
    const selection = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).trim().replace(/\s+/g, " ");
    if (!selection) return;
    const before = textarea.value.slice(0, textarea.selectionStart).trimEnd();
    const after = textarea.value.slice(textarea.selectionEnd).trimStart();
    setDraft(current => ({ ...current, intro: renumberPoints([before, `1. ${selection}`, after].filter(Boolean).join("\n\n")) }));
    setHasSelectedText(false);
  }

  async function importDocument() {
    if (!documentFile) return;
    setImporting(true);
    setImportError("");
    try {
      const form = new FormData();
      form.append("file", documentFile);
      const response = await fetch("/api/admin/blog-import", { method: "POST", body: form });
      const result = await readResult(response, "The document could not be imported.");
      setDraft(current => ({ ...current, intro: result.data.text }));
      setContentMode("text");
      setDocumentFile(null);
    } catch (error) {
      setImportError(error.message);
    } finally {
      setImporting(false);
    }
  }

  const previewIntro = contentMode === "points" ? formatPoints(pointIntro, points) : draft.intro;

  return <form className="admin-panel admin-editor" onSubmit={submit}>
    <div className="admin-editor-top"><h2>{post.id ? "Edit blog" : "New blog"}</h2><button className="admin-button quiet" type="button" onClick={close}>Close editor</button></div>
    <label>Title<input name="title" value={draft.title} onChange={field} required /></label>
    <label>URL slug<input name="slug" value={draft.slug} onChange={event => { setEditingSlug(true); field(event); }} maxLength={80} pattern="[a-zA-Z0-9-]+" required /><small>Used in the blog URL. Lowercase letters, numbers, and hyphens only.</small></label>
    <div className="admin-editor-fields">
      <label>Category<input name="category" value={draft.category} onChange={field} required /></label>
      <label>Author<input name="author" value={draft.author} onChange={field} /></label>
      <label>Status<select name="status" value={draft.status} onChange={field}>{allowedStatuses(canPublish, post.status).map(status => <option key={status}>{status}</option>)}</select></label>
      {canPublish && <label>Publish date and time (India)<input name="publishAt" type="datetime-local" value={draft.publishAt} onChange={field} /><small>Leave empty to publish now. A future time schedules the blog.</small></label>}
    </div>
    <label>Short description (optional)<textarea name="description" value={draft.description} onChange={field} rows={2} /></label>
    <div className="admin-doc-import">
      <label htmlFor="blog-document">Import article text from a DOCX file</label>
      <input id="blog-document" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={event => { setDocumentFile(event.target.files?.[0] || null); setImportError(""); }} />
      <button type="button" className="admin-button quiet" disabled={!documentFile || importing} onClick={importDocument}>
        {importing ? "Importing…" : "Import document text"}
      </button>
      <small>Extracted text will replace the article text below. Review it before saving.</small>
      {importError && <p className="admin-error" role="alert">{importError}</p>}
    </div>
    <div className="admin-content-mode" role="group" aria-label="Article content format">
      <button type="button" className="admin-button quiet" aria-pressed={contentMode === "text"} onClick={() => changeContentMode("text")}>Write article text</button>
      <button type="button" className="admin-button quiet" aria-pressed={contentMode === "points"} onClick={() => changeContentMode("points")}>Write numbered points</button>
    </div>
    {contentMode === "text"
      ? <div className="admin-article-text">
        <label htmlFor="article-text">Article text</label>
        <textarea id="article-text" ref={articleTextRef} name="intro" value={draft.intro} onChange={field} rows={8}
          onSelect={event => setHasSelectedText(event.currentTarget.selectionStart < event.currentTarget.selectionEnd)}
          required={draft.status === "Published" && draft.sections.length === 0} />
        <div className="admin-selection-tools">
          <button type="button" className="admin-button quiet" disabled={!hasSelectedText}
            onMouseDown={event => event.preventDefault()} onClick={convertSelectionToPoint}>
            Convert selection to point
          </button>
          <small>Select text in the article above, then convert it to a numbered point.</small>
        </div>
      </div>
      : <div className="admin-point-editor">
        <label>Opening text (optional)<textarea value={pointIntro} onChange={event => setPointIntro(event.target.value)} rows={3} /></label>
        {points.map((point, index) => <fieldset className="admin-point-row" key={index}>
          <legend>Point {index + 1}</legend>
          <label>Point text<textarea value={point} onChange={event => setPoints(current =>
            current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} rows={3}
            required={draft.status === "Published" && !pointIntro.trim() && draft.sections.length === 0} /></label>
          <button type="button" className="admin-button danger" onClick={() =>
            setPoints(current => current.filter((_, itemIndex) => itemIndex !== index))}>Remove point</button>
        </fieldset>)}
        <button type="button" className="admin-button quiet" onClick={() => setPoints(current => [...current, ""])}>Add point</button>
      </div>}
    <ImageField label="Featured image" value={draft.featuredImage} onChange={featuredImage => setDraft(current => ({ ...current, featuredImage }))} />
    {draft.sections.map(([heading, text], index) => <fieldset className="admin-section" key={index}>
      <legend>Section {index + 1}</legend>
      <label>Heading<input value={heading} onChange={event => section(index, 0, event.target.value)} required /></label>
      <label>Body<textarea value={text} onChange={event => section(index, 1, event.target.value)} rows={5} required /></label>
      <button type="button" className="admin-button danger" onClick={() => setDraft(current => ({ ...current, sections: current.sections.filter((_, itemIndex) => itemIndex !== index) }))}>Remove section</button>
    </fieldset>)}
    <div className="admin-editor-fields">
      <label>SEO title<input name="seoTitle" value={draft.seoTitle} onChange={field} maxLength={160} /></label>
      <label>Meta description<textarea name="metaDescription" value={draft.metaDescription} onChange={field} maxLength={300} rows={2} /></label>
    </div>
    <div className="admin-editor-actions">
      <button type="button" className="admin-button quiet" disabled={draft.sections.length >= 20}
        onClick={() => setDraft(current => ({ ...current, sections: [...current.sections, ["", ""]] }))}>Add section</button>
      <button type="button" className="admin-button quiet" onClick={() => setPreview(value => !value)}>{preview ? "Hide preview" : "Preview blog"}</button>
      <button className="admin-button primary" type="submit">{draft.status !== "Published" ? (draft.status === "Needs Review" ? "Send for review" : "Save") :
        draft.publishAt && istInputToIso(draft.publishAt) > new Date().toISOString() ? "Schedule blog" : "Publish blog"}</button>
    </div>
    {preview && <article className="admin-blog-preview">
      {draft.featuredImage && <img src={draft.featuredImage} alt="" />}
      <p>{draft.category || "Category"} · {draft.author || "OVIRA"}</p><h2>{draft.title || "Blog title"}</h2>
      <p>{draft.description || "Short description preview"}</p>
      <ArticleText text={previewIntro || "Article text preview"} className="admin-blog-preview-text" />
      {draft.sections.map(([heading, text], index) => <section key={index}><h3>{heading || "Section heading"}</h3>
        <ArticleText text={text} className="admin-blog-preview-text" />
      </section>)}
    </article>}
  </form>;
}

export default function Posts({ posts, save, remove, canPublish, canDelete }) {
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const matches = posts.filter(post => (!status || post.status === status) &&
    [post.title, post.slug, post.category, post.status].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (editing) return <Editor key={editing.id || "new"} post={editing} save={save} close={() => setEditing(null)} canPublish={canPublish} />;
  return <>
    <div className="admin-toolbar">
      <label className="admin-search">Search blogs<input type="search" value={query} placeholder="Title, slug, category, or status" onChange={event => setQuery(event.target.value)} /></label>
      <label className="admin-filter">Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{postStatuses.map(item => <option key={item}>{item}</option>)}</select></label>
      <button className="admin-button primary" type="button" onClick={() => setEditing(blank)}>Add blog</button>
    </div>
    <div className="admin-list">
      {matches.map(post => <div className="admin-post-row" key={post.id}>
        <div className="admin-record-name"><strong>{post.title}</strong><small>/{post.slug} · {post.category} · {post.status === "Published" && post.publishedAt > new Date().toISOString() ? "Scheduled" : post.status}{post.publishedAt ? " · " + dateLabel(post.publishedAt) : ""}</small></div>
        <div className="admin-post-actions">
          {post.status === "Published" && <a href={"/article/" + encodeURIComponent(post.slug)} target="_blank" rel="noreferrer">View ↗</a>}
          {canPublish && <button type="button" className="admin-button quiet" onClick={() => void save({ ...post, status: post.status === "Published" ? "Draft" : "Published" })}>
            {post.status === "Published" ? "Unpublish" : post.status === "Needs Review" ? "Approve and publish" : "Publish"}
          </button>}
          {(canPublish || ["Draft", "Needs Review"].includes(post.status)) && <button type="button" className="admin-button quiet" onClick={() => setEditing(post)}>Edit</button>}
          {canDelete && <button type="button" className="admin-button danger" onClick={() => remove("blogs", post.id, "blog")}>Delete</button>}
        </div>
      </div>)}
      {!matches.length && <p className="admin-panel">{posts.length ? "No blogs match these filters." : "Create a blog to publish it on the website."}</p>}
    </div>
  </>;
}
