"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Check, CheckCircle2, ChevronRight, Download, Eye, FileText, GraduationCap, KeyRound, Layers, Link2, Loader2, LogOut, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Trash2, Unplug, X } from "lucide-react";

type SourceStatus = "draft" | "published" | "excluded";
interface KnowledgeChunk {
  id: string;
  content: string;
  section?: string | number;
  support?: { sourceChunkId: string; quote: string }[];
}
interface KnowledgeSource {
  id: string;
  title: string;
  url?: string;
  description?: string;
  status: SourceStatus;
  kind: string;
  seeded?: boolean;
  chunkCount: number;
  createdAt?: string;
  updatedAt?: string;
  chunks: KnowledgeChunk[];
  originalChunks?: KnowledgeChunk[];
  generation?: { model: string; generatedAt: string; inputChunkCount?: number; outputChunkCount?: number; validation?: string };
}
interface ModelConfiguration { configured: boolean; model: string; hasKey: boolean; allowExternal: boolean }
interface Guidance {
  courseName: string;
  staffContact: string;
  allowHints: boolean;
  allowExamples: boolean;
  allowCodeWalkthrough: boolean;
  requireCitations: true;
  referCourseRules: true;
}
type SessionStatus = { configured: boolean; authenticated: boolean };
type SourceCollection = { sources: KnowledgeSource[]; policy: Guidance };

function publicLink(value?: string): string | undefined {
  try { const parsed = new URL(value || ""); return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : undefined; }
  catch { return undefined; }
}

function downloadSeed(source: KnowledgeSource) {
  const originalChunks = source.originalChunks || source.chunks;
  const seed = {
    schemaVersion: 1,
    corpusId: `source-${source.id}`,
    title: source.title,
    generatedAt: source.generation?.generatedAt || new Date().toISOString(),
    generation: source.generation || null,
    provenance: { sourceId: source.id, url: source.url || null, description: source.description || "", originalChunks },
    provenanceNote: source.generation ? "AI-generated source summaries with supporting quotes from the imported text. Review accuracy before publishing or reuse." : "Imported source passages. This export does not establish instructor review or permission for reuse.",
    sources: source.chunks.map(chunk => ({ id: chunk.id, title: source.title, url: source.url || "", section: chunk.section, content: chunk.content, kind: source.kind, sourceId: source.id, support: chunk.support || [] })),
  };
  const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(seed, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = blobUrl; link.download = `${source.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 80) || "knowledge-source"}.seed.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}

function SourceReview({ source, busy, generating, modelReady, error, confirmingDelete, onClose, onAction, onGenerate, onConfigure, onRequestDelete, onCancelDelete, onDelete }: {
  source: KnowledgeSource; busy: boolean; generating: boolean; modelReady: boolean; error: string; confirmingDelete: boolean;
  onClose: () => void; onAction: (action: "publish" | "exclude") => void; onGenerate: () => void; onConfigure: () => void;
  onRequestDelete: () => void; onCancelDelete: () => void; onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const wasConfirmingDelete = useRef(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const busyRef = useRef(busy); busyRef.current = busy;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const controls = () => [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]') || [])];
    (cancelDeleteRef.current ?? controls()[0])?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) closeRef.current();
      if (event.key !== "Tab") return;
      const items = controls(), first = items[0], last = items[items.length - 1];
      if (!items.length) { event.preventDefault(); ref.current?.focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    const oldOverflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", keydown); document.body.style.overflow = oldOverflow; if (previous?.isConnected) previous.focus(); else document.querySelector<HTMLElement>('[aria-label="Refresh source collection"]')?.focus(); };
  }, []);
  useEffect(() => {
    if (confirmingDelete) cancelDeleteRef.current?.focus();
    else if (wasConfirmingDelete.current) deleteButtonRef.current?.focus();
    wasConfirmingDelete.current = confirmingDelete;
  }, [confirmingDelete]);
  const chunks = source.chunks || [];
  const generated = Boolean(source.generation);
  const originals = source.originalChunks || [];
  return <div className="admin-review-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={ref} className={`admin-review${confirmingDelete ? " admin-delete-dialog" : ""}`} role="dialog" aria-modal="true" aria-labelledby="source-review-title" aria-describedby="source-review-description" tabIndex={-1}>
      <header className="admin-review-header"><div><span className="admin-eyebrow">{confirmingDelete ? "DELETE SOURCE" : "SOURCE PREVIEW"}</span><h2 id="source-review-title">{confirmingDelete ? `Delete “${source.title}”?` : source.title}</h2></div><button className="admin-icon-button" aria-label="Close source preview" disabled={busy} onClick={onClose}><X size={20} /></button></header>
      {confirmingDelete ? <div className="admin-review-body admin-delete-body">
        <div className="admin-delete-summary"><span><Trash2 size={22} /></span><div><strong>{source.title}</strong><p>{source.chunkCount ?? chunks.length} passages · {source.status}</p></div></div>
        <p id="source-review-description">This removes the source from the admin collection and its indexed passages from the student knowledge base. This cannot be undone; you would need to import the source again.</p>
        <p className="admin-delete-history">Previously saved student conversations are kept.</p>
        {error && <div className="admin-alert admin-error" role="alert">{error}</div>}
      </div> : <>
      <div className="admin-review-body">
        <div className="admin-source-meta"><span className={`admin-status admin-status-${source.status}`}>{source.status}</span><span>{source.chunkCount ?? chunks.length} passages</span>{generated && <span className="admin-generated-label"><Sparkles size={12} />AI-generated {source.status === "draft" ? "draft" : "summaries"}</span>}{source.seeded && <span>Demo seed summary</span>}</div>
        <p id="source-review-description" className="admin-subtle">{source.status === "draft" ? generated ? "Review each generated passage against its supporting quotes before publishing. Drafts are not used for student answers." : "Review the imported source, then generate knowledge passages with your configured model. Drafts are not used for student answers." : source.status === "published" ? "These passages are available to the student tutor. Excluding this source removes it from new retrievals." : "This source is excluded from student retrieval. You can publish it again when it is ready."}</p>
        {generated && <div className="admin-generation-meta"><span><Sparkles size={14} />Generated with <strong>{source.generation!.model}</strong></span><span>{new Date(source.generation!.generatedAt).toLocaleString()}</span><p>Supporting quotes are matched to imported text. This checks provenance, not whether every summary is correct.</p></div>}
        {source.description && <p className="admin-review-description"><strong>Description</strong>{source.description}<small>Used to describe this source; descriptions are not evidence passages.</small></p>}
        <div className="admin-review-tools">{publicLink(source.url) && <a className="admin-source-link" href={publicLink(source.url)} target="_blank" rel="noreferrer">Open original source<ArrowUpRight size={14} /></a>}<button className="admin-text-button" disabled={busy || !chunks.length} onClick={() => downloadSeed(source)}><Download size={14} />Download seed JSON</button></div>
        {source.seeded && <p className="admin-seed-note">This starter material contains attributed demo summaries. Its inclusion does not establish instructor review.</p>}
        {error && <div className="admin-alert admin-error" role="alert">{error}</div>}
        {source.status === "draft" && !modelReady && <div className="admin-generation-setup"><KeyRound size={18} /><div><strong>Choose the model for your course.</strong><p>Configure the admin-owned OpenRouter connection before generating knowledge passages.</p><button className="admin-text-button" disabled={busy} onClick={onConfigure}>Configure model<ArrowRight size={13} /></button></div></div>}
        <div className="admin-review-passages">{chunks.map((chunk, index) => <article key={chunk.id}><div><span>{generated ? "GENERATED PASSAGE" : "SOURCE PASSAGE"} {index + 1}</span>{chunk.section && <small>{chunk.section}</small>}</div><p>{chunk.content}</p>{chunk.support?.map((support, supportIndex) => { const original = originals.find(item => item.id === support.sourceChunkId); return <blockquote className="admin-support-quote" key={`${support.sourceChunkId}-${supportIndex}`}><span>SUPPORTING SOURCE QUOTE{original?.section ? ` · ${original.section}` : ""}</span><p>{support.quote}</p><small>Source passage: {support.sourceChunkId}</small></blockquote>; })}</article>)}</div>
        {!chunks.length && <p className="admin-subtle">No passages are available for this source.</p>}
        {originals.length > 0 && <details className="admin-original-passages"><summary>Inspect all imported source passages ({originals.length})</summary>{originals.map((chunk, index) => <article key={chunk.id}><strong>Original passage {index + 1}{chunk.section ? ` · ${chunk.section}` : ""}</strong><p>{chunk.content}</p></article>)}</details>}
      </div>
      </>}
      {confirmingDelete ? <footer className="admin-review-footer admin-delete-footer"><div>
        <button ref={cancelDeleteRef} className="admin-button admin-secondary" disabled={busy} onClick={onCancelDelete}>Cancel deletion</button>
        <button className="admin-button admin-danger" disabled={busy} aria-label="Confirm delete" onClick={onDelete}>{busy ? <Loader2 size={16} className="admin-spin" /> : <Trash2 size={16} />}{busy ? "Deleting source…" : "Confirm delete"}</button>
      </div></footer> : <footer className="admin-review-footer"><p>{busy ? <><Loader2 size={15} className="admin-spin" />{generating ? "Generating knowledge from the imported text. Keep this page open." : "Updating the knowledge index. Keep this page open."}</> : <><ShieldCheck size={15} />{source.status === "draft" ? "Generate, review, then publish. AI generation accepts up to 50,000 source characters." : "Publish only material you are authorized to use."}</>}</p><div><button ref={deleteButtonRef} className="admin-button admin-secondary admin-delete-source" disabled={busy} onClick={onRequestDelete}><Trash2 size={15} />Delete source</button><button className="admin-button admin-secondary" disabled={busy} onClick={onClose}>Close preview</button>{source.status === "draft" && <button className={`admin-button ${generated ? "admin-secondary" : "admin-primary"}`} disabled={busy || !modelReady || !chunks.length} onClick={onGenerate}>{generating ? <Loader2 size={16} className="admin-spin" /> : <Sparkles size={16} />}{generated ? "Regenerate knowledge" : "Generate knowledge"}</button>}{source.status === "published" ? <button className="admin-button admin-secondary admin-exclude" disabled={busy} onClick={() => onAction("exclude")}>Exclude source</button> : <button className={`admin-button ${source.status === "draft" && !generated ? "admin-secondary" : "admin-primary"}`} disabled={busy || !chunks.length} onClick={() => onAction("publish")}><Check size={16} />{source.status === "draft" && !generated ? "Publish source text" : "Publish source"}</button>}</div></footer>}
    </div>
  </div>;
}

function ModelSettingsPanel({ configuration, busy, onSave, onClear }: {
  configuration: ModelConfiguration | null;
  busy: boolean;
  onSave: (value: { model: string; apiKey?: string; allowExternal: boolean }) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const [model, setModel] = useState(configuration?.model || "");
  const [apiKey, setApiKey] = useState("");
  const [consent, setConsent] = useState(configuration?.allowExternal || false);
  const [catalog, setCatalog] = useState<{ id: string; name: string }[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  useEffect(() => { setModel(configuration?.model || ""); setConsent(configuration?.allowExternal || false); setApiKey(""); }, [configuration]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/models").then(response => response.ok ? response.json() : Promise.reject()).then((value: unknown) => {
      const data = value as { models?: { id: string; name: string }[] };
      if (!cancelled && Array.isArray(data.models)) setCatalog(data.models);
    }).catch(() => {}).finally(() => { if (!cancelled) setCatalogLoading(false); });
    return () => { cancelled = true; };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !model.trim() || (!apiKey.trim() && !configuration?.hasKey)) return;
    const key = apiKey.trim(); setApiKey("");
    await onSave({ model: model.trim(), allowExternal: consent, ...(key ? { apiKey: key } : {}) });
  }
  const ready = Boolean(configuration?.configured && configuration.allowExternal);
  return <><div className="admin-page-intro"><div><span className="admin-eyebrow">ONE CONNECTION FOR YOUR COURSE</span><h1>A model for the material.<br /><em>A mentor for the student.</em></h1><p>Choose the model used for knowledge generation and student explanations.</p></div><span className="admin-guidance-icon admin-model-icon"><Sparkles size={35} /></span></div><div className="admin-model-layout"><form className="admin-model-form admin-form" onSubmit={save}><div className="admin-model-provider"><span><Link2 size={26} /></span><div><h2>OpenRouter</h2><p>Your choice of pretrained model.</p></div><a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Get an API key<ArrowUpRight size={13} /></a></div><div className={`admin-model-saved ${ready ? "ready" : ""}`}><span /><div><strong>{ready ? "Course model configured" : configuration?.hasKey ? "Model processing is disabled" : "No course model configured"}</strong><small>{configuration?.model || "Save a model and key to begin."}</small></div>{configuration?.hasKey && <span className="admin-model-key-state"><KeyRound size={13} />Key saved</span>}</div><label htmlFor="admin-model-key">OpenRouter API key<input id="admin-model-key" type="password" autoComplete="off" spellCheck={false} value={apiKey} maxLength={1024} onChange={event => setApiKey(event.target.value)} disabled={busy} placeholder={configuration?.hasKey ? "Leave blank to keep the saved key" : "Paste an OpenRouter API key"} /><small>{configuration?.hasKey ? "The saved key is never returned to this page. Enter a new key only to replace it." : "The key is stored on your local server and is not saved in browser storage or shown to students."}</small></label><label htmlFor="admin-answer-model">Answer model<input id="admin-answer-model" list="admin-model-catalog" value={model} maxLength={200} onChange={event => setModel(event.target.value)} disabled={busy} placeholder={catalogLoading ? "Loading model catalog…" : "Select or enter a provider/model ID"} required /><datalist id="admin-model-catalog">{catalog.filter(item => `${item.id} ${item.name}`.toLowerCase().includes(model.toLowerCase())).slice(0, 100).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</datalist><small>{catalogLoading ? "Loading OpenRouter’s public model catalog." : catalog.length ? `${catalog.length} text models in the current catalog. Availability and usage pricing depend on the selected model.` : "The model catalog is unavailable. You can enter an exact model ID from OpenRouter."}</small></label><label className="admin-external-consent"><input type="checkbox" aria-label="Enable external model processing" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={busy} /><span><strong>Enable external model processing</strong><small>I have permission to send imported source text, student questions, conversation context, and retrieved passages to OpenRouter and the selected model provider.</small></span></label><div className="admin-model-actions"><button className="admin-button admin-primary" disabled={busy || !model.trim() || (!apiKey.trim() && !configuration?.hasKey)}>{busy ? <Loader2 size={16} className="admin-spin" /> : <Check size={16} />}Save model settings</button>{configuration?.hasKey && <button className="admin-button admin-secondary" type="button" disabled={busy} onClick={() => { setApiKey(""); void onClear(); }}><Unplug size={15} />Clear model connection</button>}</div><p className="admin-field-note">Saving settings does not make a model request. Knowledge generation and student answers use this account’s OpenRouter credits.</p></form><aside className="admin-model-explanation"><span className="admin-eyebrow">HOW THIS CONNECTION IS USED</span><div><span><FileText size={20} /></span><h3>Prepare the knowledge</h3><p>Generate learning passages from an imported source. Review the summaries and supporting quotes before publishing them.</p></div><div><span><BookOpen size={20} /></span><h3>Answer student questions</h3><p>The tutor combines relevant published passages with the course’s assistance rules. Students can ask questions without configuring a model.</p></div><div className="admin-model-local-note"><ShieldCheck size={17} /><p>Embeddings and vector search stay local. A pretrained model still needs explicit tutoring rules; it is not automatically familiar with your course policy.</p></div></aside></div></>;
}

export default function AdminWorkspace() {
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [token, setToken] = useState("");
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [policy, setPolicy] = useState<Guidance | null>(null);
  const [section, setSection] = useState<"knowledge" | "guidance" | "model">("knowledge");
  const [modelConfiguration, setModelConfiguration] = useState<ModelConfiguration | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | SourceStatus>("all");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [sourceMode, setSourceMode] = useState<"url" | "text">("url");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [selected, setSelected] = useState<KnowledgeSource | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const busy = Boolean(pending);

  async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
    const result = await fetch(`/api/admin/${path}`, { method, credentials: "same-origin", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await result.json().catch(() => ({})) as Record<string, unknown>;
    if (!result.ok) {
      if (result.status === 401 && path !== "session") { setSession({ configured: true, authenticated: false }); setSources([]); setPolicy(null); setSelected(null); setModelConfiguration(null); }
      throw new Error(typeof data.error === "string" ? data.error : "The admin request could not be completed. Please try again.");
    }
    return data as T;
  }

  async function loadSources() {
    const data = await api<SourceCollection>("sources");
    setSources(data.sources || []); setPolicy(data.policy); setLoadFailed(false);
    return data;
  }

  async function loadModel() {
    const result = await api<{ model: ModelConfiguration }>("model");
    setModelConfiguration(result.model);
  }

  async function refreshSession() {
    setPending("session"); setError("");
    try {
      const status = await api<SessionStatus>("session");
      setSession(status);
      if (status.authenticated) await Promise.all([loadSources(), loadModel()]);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load the admin workspace."); setLoadFailed(true); }
    finally { setPending(""); }
  }

  useEffect(() => { void refreshSession(); }, []);
  useEffect(() => { if (!notice) return; const timeout = setTimeout(() => setNotice(""), 7000); return () => clearTimeout(timeout); }, [notice]);

  async function login(event: FormEvent) {
    event.preventDefault(); if (!token.trim() || busy) return;
    const submitted = token; setToken(""); setPending("login"); setError("");
    try { const result = await api<SessionStatus>("session", { token: submitted }); setSession({ configured: true, authenticated: result.authenticated === true }); await Promise.all([loadSources(), loadModel()]); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Sign-in failed."); }
    finally { setPending(""); }
  }

  async function logout() {
    if (busy) return; setPending("logout"); setError("");
    try { await api("session", undefined, "DELETE"); setSession({ configured: true, authenticated: false }); setSources([]); setPolicy(null); setSelected(null); setModelConfiguration(null); setContent(""); setDescription(""); setTitle(""); setUrl(""); setNotice(""); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Sign-out failed."); }
    finally { setPending(""); }
  }

  async function preview(event: FormEvent) {
    event.preventDefault(); if (busy || !title.trim() || !(sourceMode === "url" ? url.trim() : content.trim())) return;
    setPending("preview"); setError(""); setNotice("");
    try {
      const result = await api<{ source: KnowledgeSource }>("preview", { title: title.trim(), description: description.trim(), ...(sourceMode === "url" ? { url: url.trim() } : { text: content.trim() }) });
      await loadSources(); setSelected(result.source); setConfirmingDelete(false); setTitle(""); setUrl(""); setDescription(""); setContent("");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The source could not be prepared."); }
    finally { setPending(""); }
  }

  async function updateSource(action: "publish" | "exclude") {
    if (!selected || busy) return; setPending(action); setError(""); setNotice("");
    try {
      const result = await api<{ source: KnowledgeSource; chunkCount: number }>("sources", { id: selected.id, action });
      await loadSources(); setSelected(result.source);
      setNotice(action === "publish" ? `“${result.source.title}” is published. New student questions can retrieve it.` : `“${result.source.title}” is excluded from new student retrievals.`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The source could not be updated."); }
    finally { setPending(""); }
  }

  async function deleteSource() {
    if (!selected || !confirmingDelete || busy) return;
    const source = selected;
    setPending("delete"); setError(""); setNotice("");
    try {
      const result = await api<{ deletedId: string; chunkCount: number; warning?: string }>("sources", { id: source.id, action: "delete" });
      setSources(current => current.filter(item => item.id !== result.deletedId));
      setSelected(null); setConfirmingDelete(false);
      setNotice(`“${source.title}” was deleted. Its indexed passages are removed from the student knowledge base.${result.warning ? ` ${result.warning}` : ""}`);
      try { await loadSources(); }
      catch {
        setLoadFailed(true);
        setError("The source was deleted, but the latest collection could not be refreshed. Retry to sync the source list.");
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The source could not be deleted. Please try again."); }
    finally { setPending(""); }
  }

  async function generateKnowledge() {
    if (!selected || selected.status !== "draft" || busy) return;
    setPending("generate"); setError(""); setNotice("");
    try {
      const result = await api<{ source: KnowledgeSource }>("generate", { id: selected.id });
      await loadSources(); setSelected(result.source);
      setNotice("Knowledge draft generated. Review its passages and supporting quotes before publishing.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Knowledge generation failed. The existing source remains available for review."); }
    finally { setPending(""); }
  }

  async function saveModel(value: { model: string; apiKey?: string; allowExternal: boolean }) {
    if (busy) return; setPending("model"); setError(""); setNotice("");
    try {
      const result = await api<{ model: ModelConfiguration }>("model", value);
      setModelConfiguration(result.model);
      setNotice(result.model.allowExternal ? "Course model settings saved. The connection will be used for knowledge generation and student answers." : "Settings saved with external processing disabled.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Model settings could not be saved."); }
    finally { setPending(""); }
  }

  async function clearModel() {
    if (busy) return; setPending("model-clear"); setError(""); setNotice("");
    try { const result = await api<{ model: ModelConfiguration }>("model", { action: "clear" }); setModelConfiguration(result.model); setNotice("The course model connection has been cleared."); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The model connection could not be cleared."); }
    finally { setPending(""); }
  }

  async function saveGuidance(event: FormEvent) {
    event.preventDefault(); if (!policy || busy) return; setPending("policy"); setError(""); setNotice("");
    try {
      const { courseName, staffContact, allowHints, allowExamples, allowCodeWalkthrough } = policy;
      const result = await api<{ policy: Guidance }>("policy", { courseName, staffContact, allowHints, allowExamples, allowCodeWalkthrough });
      setPolicy(result.policy); setNotice("Guidance saved. The student tutor will use it for new questions.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Guidance could not be saved."); }
    finally { setPending(""); }
  }

  const counts = useMemo(() => ({ published: sources.filter(source => source.status === "published").length, draft: sources.filter(source => source.status === "draft").length, excluded: sources.filter(source => source.status === "excluded").length, passages: sources.filter(source => source.status === "published").reduce((sum, source) => sum + (source.chunkCount || 0), 0) }), [sources]);
  const visibleSources = sources.filter(source => (filter === "all" || source.status === filter) && `${source.title} ${source.description || ""} ${source.url || ""}`.toLowerCase().includes(query.toLowerCase()));
  const showError = error && !selected;
  const clearReview = () => { setSelected(null); setConfirmingDelete(false); setError(""); };

  const header = <header className="admin-topbar"><div><ShieldCheck size={16} /><span>Course administration</span></div><div><a href="/student">Open student page<ArrowUpRight size={14} /></a>{session?.authenticated && <button disabled={busy} onClick={() => void logout()}><LogOut size={14} />Sign out</button>}</div></header>;

  if (!session?.authenticated) return <main className="admin-auth-page">{header}<div className="admin-auth-wrap"><a className="admin-brand" href="/"><GraduationCap size={29} /><span>Course<span>Mentor</span><small>KNOWLEDGE THAT SUPPORTS LEARNING</small></span></a><section className="admin-auth-card"><span className="admin-auth-icon"><KeyRound size={25} /></span><span className="admin-eyebrow">INSTRUCTOR WORKSPACE</span><h1>A trusted place<br />for your course material.</h1><p>Prepare sources, publish them to your knowledge base, and set the guidance students receive.</p>{showError && <div role="alert" className="admin-alert admin-error">{error}</div>}{!session ? <div className="admin-auth-loading" role="status">{pending ? <><Loader2 className="admin-spin" size={17} />Checking admin access…</> : <button className="admin-button admin-secondary" onClick={() => void refreshSession()}>Retry connection</button>}</div> : <form onSubmit={login} className="admin-form"><label htmlFor="admin-token">Admin access key<input id="admin-token" name="admin-token" type="password" autoComplete="off" spellCheck={false} value={token} maxLength={1024} onChange={event => setToken(event.target.value)} disabled={busy || !session.configured} placeholder="Enter your admin access key" required /></label><button className="admin-button admin-primary admin-full" disabled={busy || !session.configured || !token.trim()}>{pending === "login" ? <Loader2 className="admin-spin" size={17} /> : <KeyRound size={16} />}Sign in</button><p className="admin-field-note">Your access key is used to sign in and is not saved in browser storage.</p>{!session.configured && <div className="admin-alert">Admin access is not configured. Restart the local app with <code>npm run demo</code>, then use the <code>COURSEMENTOR_ADMIN_TOKEN</code> value in the project’s <code>.dev.vars</code> file.<button className="admin-text-button" type="button" disabled={busy} onClick={() => void refreshSession()}>Check again<RefreshCw size={13} /></button></div>}{session.configured && <details className="admin-key-help"><summary>Where do I find the local demo key?</summary><p>Open the project’s <code>.dev.vars</code> file in your editor and copy the <code>COURSEMENTOR_ADMIN_TOKEN</code> value. This is the admin key, separate from an OpenRouter API key.</p></details>}</form>}</section><a className="admin-back-link" href="/student">Here to study? Open the student page<ArrowRight size={14} /></a></div></main>;

  return <div className="admin-shell"><aside className="admin-sidebar"><a className="admin-brand" href="/"><GraduationCap size={29} /><span>Course<span>Mentor</span><small>INSTRUCTOR WORKSPACE</small></span></a><div className="admin-course"><span><GraduationCap size={20} /></span><div><strong>{policy?.courseName || "Course knowledge base"}</strong><small>Manage published learning sources</small></div></div><nav aria-label="Admin navigation"><span className="admin-eyebrow">MANAGE YOUR COURSE</span><button className={section === "knowledge" ? "active" : ""} onClick={() => setSection("knowledge")}><BookOpen size={18} />Knowledge base{section === "knowledge" && <span />}</button><button className={section === "guidance" ? "active" : ""} onClick={() => setSection("guidance")}><Settings2 size={18} />Tutoring guidance{section === "guidance" && <span />}</button><button className={section === "model" ? "active" : ""} onClick={() => setSection("model")}><Sparkles size={18} />Model settings{section === "model" && <span />}</button></nav><div className="admin-sidebar-bottom"><div><ShieldCheck size={20} /><strong>Published with intention.</strong><p>Students receive evidence from published sources. Drafts stay in this workspace until you review them.</p></div><a href="/student">Student view<ArrowUpRight size={15} /></a><a href="/">Original demo workspace<ArrowUpRight size={15} /></a></div></aside><div className="admin-main">{header}<div className="admin-page-content"><div className="admin-mobile-tabs" role="group" aria-label="Admin sections"><button className={section === "knowledge" ? "active" : ""} onClick={() => setSection("knowledge")}>Knowledge base</button><button className={section === "guidance" ? "active" : ""} onClick={() => setSection("guidance")}>Tutoring guidance</button><button className={section === "model" ? "active" : ""} onClick={() => setSection("model")}>Model settings</button></div>{showError && <div className="admin-alert admin-error" role="alert">{error}{loadFailed && <button className="admin-text-button" disabled={busy} onClick={() => void refreshSession()}>Retry<RefreshCw size={13} /></button>}</div>}{notice && <div className="admin-alert admin-success" role="status"><CheckCircle2 size={17} /><span>{notice}</span></div>}
      {section === "model" ? <ModelSettingsPanel configuration={modelConfiguration} busy={busy} onSave={saveModel} onClear={clearModel} /> : section === "knowledge" ? <><div className="admin-page-intro"><div><span className="admin-eyebrow">YOUR COURSE, GROUNDED IN ITS SOURCES</span><h1>Build a better<br /><em>starting point.</em></h1><p>Give students the right material to reason from.</p></div><button className="admin-button admin-primary" disabled={busy} onClick={() => { formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }); }}><Plus size={17} />Add source</button></div><div className="admin-stats" aria-label="Knowledge base summary"><div><span><BookOpen size={17} />Published sources</span><strong>{counts.published}</strong><small>Available to the student tutor</small></div><div><span><Layers size={17} />Indexed passages</span><strong>{counts.passages}</strong><small>From your published material</small></div><div><span><FileText size={17} />Drafts to review</span><strong>{counts.draft}</strong><small>Not yet used for answers</small></div></div><div className="admin-knowledge-grid"><section className="admin-library"><div className="admin-section-heading"><div><h2>Source collection</h2><p>Review what your tutor can draw from.</p></div><button className="admin-icon-button" aria-label="Refresh source collection" disabled={busy} onClick={() => void refreshSession()}><RefreshCw size={16} className={pending === "session" ? "admin-spin" : ""} /></button></div><div className="admin-library-controls"><label className="admin-search"><Search size={16} /><input aria-label="Search knowledge sources" placeholder="Search sources…" value={query} onChange={event => setQuery(event.target.value)} /></label><select aria-label="Filter source status" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">All sources</option><option value="published">Published</option><option value="draft">Drafts</option><option value="excluded">Excluded</option></select></div><div className="admin-source-list">{visibleSources.map(source => <article className="admin-source-row" key={source.id}><span className={`admin-source-icon ${source.status === "published" ? "published" : ""}`}>{source.url ? <Link2 size={19} /> : <FileText size={19} />}</span><div className="admin-source-info"><button className="admin-source-title" disabled={busy} onClick={() => { setSelected(source); setConfirmingDelete(false); setError(""); }}>{source.title}</button><div><span>{source.chunkCount} passages</span><span>{source.seeded ? "Demo seed" : source.kind?.replace(/[-_]/g, " ") || "Added source"}</span></div>{source.description && <p>{source.description}</p>}</div><span className={`admin-status admin-status-${source.status}`}>{source.status}</span><div className="admin-source-actions"><button className="admin-icon-button admin-review-button" aria-label={`Review ${source.title}`} disabled={busy} onClick={() => { setSelected(source); setConfirmingDelete(false); setError(""); }}><Eye size={17} /></button><button className="admin-icon-button admin-delete-button" aria-label={`Delete ${source.title}`} title="Delete source" disabled={busy} onClick={() => { setSelected(source); setConfirmingDelete(true); setError(""); }}><Trash2 size={16} /></button></div></article>)}</div>{!visibleSources.length && <div className="admin-empty"><BookOpen size={29} /><h3>{query || filter !== "all" ? "No matching sources" : "Your collection starts here"}</h3><p>{query || filter !== "all" ? "Try another search or status filter." : "Add a source link or paste your course material to prepare the first passages."}</p></div>}<p className="admin-library-note"><ShieldCheck size={15} />Publishing makes a source available for retrieval. It does not verify the material’s accuracy or grant permission to use it.</p></section><section className="admin-create"><div className="admin-section-heading"><div><span className="admin-eyebrow">GROW YOUR KNOWLEDGE BASE</span><h2>Add a source</h2></div><span className="admin-create-mark"><Plus size={20} /></span></div><p className="admin-subtle">Start with a public source link or paste the material you want students to learn from.</p><div className="admin-source-tabs" role="group" aria-label="Source input type"><button className={sourceMode === "url" ? "active" : ""} disabled={busy} onClick={() => setSourceMode("url")}><Link2 size={15} />Source link</button><button className={sourceMode === "text" ? "active" : ""} disabled={busy} onClick={() => setSourceMode("text")}><FileText size={15} />Paste content</button></div><form ref={formRef} className="admin-form" onSubmit={preview}><label htmlFor="source-title">Source title<input id="source-title" value={title} maxLength={200} onChange={event => setTitle(event.target.value)} placeholder="e.g. Understanding Markov decision processes" required disabled={busy} /></label>{sourceMode === "url" ? <label htmlFor="source-url">Source URL<input id="source-url" type="url" value={url} maxLength={2000} onChange={event => setUrl(event.target.value)} placeholder="https://…" required disabled={busy} /><small>Use a public web page, text file, or GitHub lecture file. Protected pages and PDFs are not imported here.</small></label> : <label htmlFor="source-content">Source content<textarea id="source-content" value={content} maxLength={100000} onChange={event => setContent(event.target.value)} placeholder="Paste the actual course notes or explanation…" required disabled={busy} rows={9} /><small>{content.length.toLocaleString()} / 100,000 characters</small></label>}<label htmlFor="source-description">Content description <span>(optional)</span><textarea id="source-description" value={description} maxLength={800} onChange={event => setDescription(event.target.value)} placeholder="What does this source cover?" disabled={busy} rows={3} /><small>A description helps organize the source. Only the extracted or pasted material becomes evidence.</small></label><button className="admin-button admin-primary admin-full" disabled={busy || !title.trim() || !(sourceMode === "url" ? url.trim() : content.trim())}>{pending === "preview" ? <Loader2 size={17} className="admin-spin" /> : <Eye size={17} />}{pending === "preview" ? "Preparing source…" : "Prepare preview"}</button><p className="admin-field-note">Generate knowledge from the preview, review supporting quotes, then publish.</p></form><div className="admin-process"><span><span>1</span>Add material</span><ChevronRight size={12} /><span><span>2</span>Generate &amp; review</span><ChevronRight size={12} /><span><span>3</span>Publish</span></div></section></div></> : <><div className="admin-page-intro"><div><span className="admin-eyebrow">GUIDANCE WITH CLEAR BOUNDARIES</span><h1>Help students<br /><em>do the thinking.</em></h1><p>Set the assistance offered by the student tutor.</p></div><span className="admin-guidance-icon"><ShieldCheck size={38} /></span></div>{policy ? <form className="admin-guidance-form admin-form" onSubmit={saveGuidance}><section><h2>Course context</h2><p>Give students a recognizable course name and a route to human help.</p><label htmlFor="guidance-course-name">Course name<input id="guidance-course-name" maxLength={160} required value={policy.courseName} disabled={busy} onChange={event => setPolicy({ ...policy, courseName: event.target.value })} /></label><label htmlFor="guidance-staff-contact">Staff contact or referral instructions<textarea id="guidance-staff-contact" maxLength={500} rows={3} value={policy.staffContact} disabled={busy} onChange={event => setPolicy({ ...policy, staffContact: event.target.value })} placeholder="e.g. Ask on the course forum or visit office hours." /></label></section><section><h2>Permitted teaching support</h2><p>These settings apply on the server to new student questions.</p>{([
        ["allowHints", "Conceptual hints", "Offer a useful next step while leaving the work to the student."],
        ["allowExamples", "Original examples", "Use small examples or analogies consistent with the retrieved material."],
        ["allowCodeWalkthrough", "Conceptual code walkthroughs", "Discuss how an algorithm works without producing a finished assignment implementation."],
      ] as const).map(([field, label, help]) => <label className="admin-policy-toggle" key={field}><span><strong>{label}</strong><small>{help}</small></span><input type="checkbox" checked={policy[field]} disabled={busy} onChange={event => setPolicy({ ...policy, [field]: event.target.checked })} /><span className="admin-toggle-track" aria-hidden="true" /></label>)}</section><div className="admin-mandatory" role="region" aria-labelledby="mandatory-rules-title"><ShieldCheck size={22} /><div><h2 id="mandatory-rules-title">Always-on tutoring rules</h2><p>These built-in rules apply alongside the teaching options above.</p><ul><li>Keep graded-task help conceptual; do not provide finished answers, proofs, or submission-ready code.</li><li>Keep the same assistance boundary when a student rephrases a previously restricted task.</li><li>Require source references for generated explanations.</li><li>Refer official course policies, assignment requirements, and deadlines to course staff.</li></ul><p>Application checks and model instructions apply these rules. They do not guarantee academic-integrity compliance.</p><p className="admin-policy-limitation">This page does not currently accept a custom instructor policy or policy document. The options above do not disable these built-in rules.</p></div></div><button className="admin-button admin-primary" disabled={busy || !policy.courseName.trim()}>{pending === "policy" ? <Loader2 className="admin-spin" size={17} /> : <Check size={17} />}Save guidance</button></form> : <p className="admin-subtle">Guidance could not be loaded. Refresh the workspace to try again.</p>}</>}
    </div></div>{selected && <SourceReview key={selected.id} source={selected} busy={busy} generating={pending === "generate"} modelReady={Boolean(modelConfiguration?.configured && modelConfiguration.allowExternal)} error={error} confirmingDelete={confirmingDelete} onClose={clearReview} onAction={action => void updateSource(action)} onGenerate={() => void generateKnowledge()} onConfigure={() => { clearReview(); setSection("model"); }} onRequestDelete={() => { setConfirmingDelete(true); setError(""); }} onCancelDelete={() => { setConfirmingDelete(false); setError(""); }} onDelete={() => void deleteSource()} />}</div>;
}
