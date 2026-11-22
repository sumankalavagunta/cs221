"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, BarChart3, BookOpen, Check, ChevronDown, ChevronRight, Code2, Compass, Copy, Download, FileText, GitBranch, GraduationCap, KeyRound, Layers, Lightbulb, Link2, Loader2, Menu, MessageSquare, Plus, Search, Settings2, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, Trash2, Unplug, X } from "lucide-react";
import { defaultPolicy, demoDocuments, suggestedQuestions } from "@/lib/course-data";
import type { AssistancePolicy, ChatMessage, CourseDocument, RetrievedPassage, StudySession, TutorMode, TutorResponse, ViewName } from "@/lib/course-types";

const STORAGE_KEY = "coursementor.workspace.v1";
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const navigation = [
  { id: "tutor", label: "Study with Mentor", icon: MessageSquare },
  { id: "library", label: "Course materials", icon: BookOpen },
  { id: "insights", label: "Study insights", icon: BarChart3 },
  { id: "settings", label: "Guidance settings", icon: Settings2 },
] as const;
type SessionConnection = { apiKey: string; model: string; allowExternal: true };
type ModalName = "search" | "upload" | "connect" | "referral" | "clear" | "corpus" | null;
type RetrievalChoice = "workspace" | "mountaincar-semantic" | "mountaincar-keyword";
type LearningLevel = "beginner" | "intermediate" | "advanced";
type RagStatus = {
  status: "ready" | "unavailable" | "not_configured";
  model?: string;
  dimensions?: number;
  chunkCount?: number;
  corpus: { id: string; title: string; sources: { id: string; title: string; url: string; section: number | string; content: string; kind: string; topics?: string[] }[] };
};
const mountainCarQuestions = [
  "Why might the Mountain Car need to move away from the goal first?",
  "Why does the Mountain Car state include both position and velocity?",
  "How do model-based and model-free reinforcement learning differ?",
  "What changes when we use function approximation instead of a Q-table?",
];
const strategyLabels: Record<string, string> = { explain: "Explain a concept", hint: "Offer a hint", check_understanding: "Check understanding", clarify: "Ask for clarification", refer: "Refer to course staff" };
function sourceLink(value?: string): string | undefined {
  try { const url = new URL(value || ""); return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined; } catch { return undefined; }
}

function RetrievalEvidence({ response, onOpen }: { response: TutorResponse; onOpen: (passage: RetrievedPassage) => void }) {
  if (!response.retrieval || response.retrieval.corpusId === "workspace") return null;
  const evidence = response.retrieval;
  return <details className="retrieval-evidence" open>
    <summary><Search size={14} /><strong>{evidence.method === "semantic" ? "Semantic retrieval" : "Keyword retrieval"}</strong><span>{evidence.candidates.length} passages</span><ChevronDown size={13} /></summary>
    {evidence.status === "unavailable" ? <p className="retrieval-note">Local semantic search is unavailable. No vector results were used.</p> : evidence.status === "no_match" ? <p className="retrieval-note">No passage cleared the relevance threshold. Add context or ask about the source collection.</p> : <>
      <p className="retrieval-note">{evidence.method === "semantic" ? `${evidence.embeddingModel || "Local embedding model"}${evidence.dimensions ? ` · ${evidence.dimensions} dimensions` : ""}` : "Word matching over the same MountainCar collection."}{evidence.latencyMs !== undefined ? ` · ${evidence.latencyMs} ms` : ""}</p>
      <div className="retrieval-matches">{evidence.candidates.map((passage, index) => <button key={`${passage.documentId}-${index}`} onClick={() => onOpen(passage)}><span className="retrieval-match-title"><strong>{index + 1}. {passage.title}</strong><span>{evidence.method === "semantic" ? "Cosine" : "Score"} {passage.score.toFixed(3)}</span></span><span className="retrieval-excerpt">{passage.excerpt}</span><span className="retrieval-source-action">Inspect source summary<ArrowUpRight size={12} /></span></button>)}</div>
    </>}
    {response.teaching && <p className="teaching-choice"><Lightbulb size={13} /><span><strong>{strategyLabels[response.teaching.strategy] || response.teaching.strategy}</strong> · {response.teaching.learnerLevel}<br />{response.teaching.reason}</span></p>}
  </details>;
}

function saveFile(name: string, data: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Dialog({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea, select, a[href], [tabindex="0"]') ?? [])];
    focusable()[0]?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key === "Tab") {
        const items = focusable(), first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handle);
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", handle); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <div className="dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={ref} className={`dialog ${wide ? "dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="dialog-heading"><div className="dialog-head"><h2 id="dialog-heading">{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>{children}</div></div>;
}

export default function CourseMentor() {
  const [view, setView] = useState<ViewName>("tutor");
  const [documents, setDocuments] = useState<CourseDocument[]>(demoDocuments);
  const [policy, setPolicy] = useState<AssistancePolicy>(defaultPolicy);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<TutorMode>("guided");
  const [retrievalMode, setRetrievalMode] = useState<RetrievalChoice>("workspace");
  const [learnerLevel, setLearnerLevel] = useState<LearningLevel>("beginner");
  const [ragStatus, setRagStatus] = useState<RagStatus | null>(null);
  const [ragLoading, setRagLoading] = useState(false);
  const [selectedPassage, setSelectedPassage] = useState<RetrievedPassage | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [modal, setModal] = useState<ModalName>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [connection, setConnection] = useState<SessionConnection | null>(null);
  const [serverLive, setServerLive] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [modelInput, setModelInput] = useState("");
  const [externalAllowed, setExternalAllowed] = useState(false);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [modelLoading, setModelLoading] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadTopic, setUploadTopic] = useState("");
  const [uploadText, setUploadText] = useState("");
  const [uploadAllowed, setUploadAllowed] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const storageFailure = useRef(false);

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (value?.version === 1) {
        if (Array.isArray(value.documents) && value.documents.every((d: CourseDocument) => d && typeof d.id === "string" && typeof d.content === "string" && typeof d.title === "string")) setDocuments(value.documents);
        if (Array.isArray(value.sessions)) setSessions(value.sessions.filter((s: StudySession) => s && typeof s.title === "string" && Array.isArray(s.messages)).slice(0, 40));
        if (value.policy && typeof value.policy.courseName === "string") setPolicy({ ...defaultPolicy, ...value.policy });
        if (typeof value.activeId === "string" && value.sessions?.some((s: StudySession) => s?.id === value.activeId)) setActiveId(value.activeId);
        if (["workspace", "mountaincar-semantic", "mountaincar-keyword"].includes(value.retrievalMode)) setRetrievalMode(value.retrievalMode);
        if (["beginner", "intermediate", "advanced"].includes(value.learnerLevel)) setLearnerLevel(value.learnerLevel);
        if (value.mode === "guided" || value.mode === "baseline") setMode(value.mode);
      }
    } catch { setToast("Saved workspace could not be loaded. You can still use this session."); }
    setReady(true);
    fetch("/api/health").then(r => r.json()).then(data => setServerLive((data as { mode?: string }).mode === "live")).catch(() => {});
    void refreshRagStatus();
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, documents, policy, sessions, activeId, mode, retrievalMode, learnerLevel })); }
    catch { if (!storageFailure.current) { storageFailure.current = true; setToast("Browser storage is full or unavailable. Changes will last only for this session."); } }
  }, [documents, policy, sessions, activeId, mode, retrievalMode, learnerLevel, ready]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 4500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { const handler = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key === "k") { event.preventDefault(); setModal("search"); } }; document.addEventListener("keydown", handler); return () => document.removeEventListener("keydown", handler); }, []);
  useEffect(() => {
    if (!mobileNav) return;
    const previous = document.activeElement as HTMLElement | null;
    const items = () => [...(sidebarRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])];
    items()[0]?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNav(false);
      if (event.key === "Tab") {
        const all = items(), first = all[0], last = all[all.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handler);
    return () => { document.removeEventListener("keydown", handler); previous?.focus(); };
  }, [mobileNav]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [sessions, busy]);
  useEffect(() => {
    if (modal !== "connect" || models.length) return;
    let cancelled = false; setModelLoading(true);
    fetch("/api/models").then(r => r.ok ? r.json() : Promise.reject()).then(value => { const data = value as { models?: { id: string; name: string }[] }; if (!cancelled && Array.isArray(data.models)) setModels(data.models); }).catch(() => {}).finally(() => { if (!cancelled) setModelLoading(false); });
    return () => { cancelled = true; };
  }, [modal, models.length]);

  const activeSession = sessions.find(s => s.id === activeId);
  const currentRetrieval = activeSession?.retrievalMode ?? retrievalMode;
  const currentLevel = activeSession?.learnerLevel ?? learnerLevel;
  const isMountainCar = currentRetrieval !== "workspace";
  const messages = activeSession?.messages ?? [];
  const latestResponse = [...messages].reverse().find(m => m.response)?.response;
  const activeDocuments = documents.filter(d => d.approved);
  const visibleDocuments = documents.filter(d => `${d.title} ${d.topic}`.toLowerCase().includes(librarySearch.toLowerCase()));
  const selectedSource = documents.find(d => d.id === sourceId);
  const responses = useMemo(() => sessions.flatMap(s => s.messages).filter(m => m.response), [sessions]);
  const feedbackCount = responses.filter(m => m.feedback).length;
  const helpfulCount = responses.filter(m => m.feedback === "helpful").length;
  const connectionLabel = connection ? "OpenRouter · session key" : serverLive ? "OpenRouter · workspace" : "Sample mode";
  const switchView = (next: ViewName) => { setView(next); setMobileNav(false); };
  const newSession = () => { setActiveId(null); setQuestion(""); setError(""); switchView("tutor"); inputRef.current?.focus(); };
  const openConnection = () => { setModelInput(connection?.model ?? ""); setKeyInput(""); setExternalAllowed(false); setModal("connect"); };
  const closeModal = () => { setModal(null); setKeyInput(""); setExternalAllowed(false); setUploadError(""); };
  const openUpload = () => { setUploadTitle(""); setUploadTopic(""); setUploadText(""); setUploadAllowed(false); setUploadError(""); setModal("upload"); };

  async function refreshRagStatus() {
    setRagLoading(true);
    try {
      const response = await fetch("/api/rag");
      if (!response.ok) throw new Error("Local search unavailable");
      const data = await response.json() as RagStatus;
      if (!data.corpus || !Array.isArray(data.corpus.sources)) throw new Error("Invalid collection");
      setRagStatus(data);
    } catch { setRagStatus(null); }
    finally { setRagLoading(false); }
  }

  function chooseRetrieval(next: RetrievalChoice) {
    if (next === currentRetrieval) return;
    setRetrievalMode(next);
    setLearnerLevel(currentLevel);
    setMode(activeSession?.mode ?? mode);
    newSession();
  }

  function chooseLevel(next: LearningLevel) {
    setLearnerLevel(next);
    if (activeSession) setSessions(all => all.map(s => s.id === activeSession.id ? { ...s, learnerLevel: next } : s));
  }

  function openPassage(passage: RetrievedPassage) {
    if (documents.some(d => d.id === passage.documentId) && !passage.sourceUrl) setSourceId(passage.documentId);
    else setSelectedPassage(passage);
  }

  function resumeSession(session: StudySession) {
    setActiveId(session.id); setMode(session.mode); setRetrievalMode(session.retrievalMode === "published-semantic" ? "workspace" : session.retrievalMode ?? "workspace"); setLearnerLevel(session.learnerLevel ?? "beginner"); setError(""); switchView("tutor");
  }

  async function sendQuestion(text = question) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    if (!policy.courseName.trim()) { setError("Add a course name in Guidance settings before sending a question."); return; }
    if (trimmed.length > 2000) { setError("Please keep your question under 2,000 characters."); return; }
    const targetId = activeSession?.id ?? uid();
    const userMessage: ChatMessage = { id: uid(), role: "user", content: trimmed, createdAt: now() };
    const history = (activeSession?.messages ?? []).slice(-10).map(m => ({ role: m.role, content: m.content.slice(0, 6000) }));
    if (activeSession) setSessions(all => all.map(s => s.id === targetId ? { ...s, messages: [...s.messages, userMessage], updatedAt: now() } : s));
    else setSessions(all => [{ id: targetId, title: trimmed.slice(0, 64), createdAt: now(), updatedAt: now(), mode, retrievalMode: currentRetrieval, learnerLevel: currentLevel, messages: [userMessage] }, ...all].slice(0, 40));
    setActiveId(targetId); setQuestion(""); setBusy(true); setError(""); setView("tutor");
    try {
      const result = await fetch("/api/tutor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: trimmed, mode: activeSession?.mode ?? mode, retrievalMode: currentRetrieval, learnerLevel: currentLevel, history, documents: isMountainCar ? [] : documents, policy, ...(connection ? { connection } : {}) }) });
      const data = await result.json() as TutorResponse & { error?: string };
      if (!result.ok) throw new Error(data.error || "The tutor could not respond. Please try again.");
      const response = data as TutorResponse;
      if (typeof response.message !== "string") throw new Error("The tutor returned an unexpected response. Please try again.");
      const answer: ChatMessage = { id: response.id || uid(), role: "assistant", content: response.message, createdAt: now(), response };
      setSessions(all => all.map(s => s.id === targetId ? { ...s, messages: [...s.messages, answer], updatedAt: now() } : s));
    } catch (err) { setError(err instanceof Error ? err.message : "The connection was interrupted. Please try again."); }
    finally { setBusy(false); }
  }

  function giveFeedback(id: string, feedback: "helpful" | "unhelpful") {
    setSessions(all => all.map(s => ({ ...s, messages: s.messages.map(m => m.id === id ? { ...m, feedback: m.feedback === feedback ? undefined : feedback } : m) })));
  }
  async function copyText(text: string) { try { await navigator.clipboard.writeText(text); setToast("Copied to clipboard."); } catch { setToast("Clipboard unavailable. Select the text to copy it."); } }
  function submitUpload(event: FormEvent) {
    event.preventDefault();
    if (!uploadTitle.trim() || !uploadText.trim() || !uploadAllowed) return;
    if (uploadText.length > 20000) { setUploadError("Keep each source under 20,000 characters for this prototype."); return; }
    if (documents.reduce((total, d) => total + d.content.length, 0) + uploadText.length > 115000) { setUploadError("The workspace is near its 120,000-character limit. Remove a source first."); return; }
    if (documents.length >= 20) { setUploadError("This workspace supports up to 20 materials. Remove one before adding another."); return; }
    const doc: CourseDocument = { id: uid(), title: uploadTitle.trim(), topic: uploadTopic.trim() || "Your materials", content: uploadText.trim(), kind: "notes", approved: true, origin: "upload", updatedAt: now() };
    setDocuments(all => [...all, doc]); closeModal(); setToast("Material added to this browser’s workspace.");
  }
  function exportStudyData() {
    const records = sessions.flatMap(s => s.messages.filter(m => m.response).map(m => ({ sessionId: s.id, mode: s.mode, retrievalMode: s.retrievalMode ?? "workspace", learnerLevel: s.learnerLevel ?? "beginner", retrievalMethod: m.response!.retrieval?.method ?? "lexical", teachingStrategy: m.response!.teaching?.strategy ?? null, timestamp: m.createdAt, kind: m.response!.kind, provider: m.response!.provider, latencyMs: m.response!.latencyMs, sourceCount: m.response!.citations.length, feedback: m.feedback ?? null })));
    saveFile("coursementor-study-observations.json", JSON.stringify({ exportedAt: now(), note: "Local interaction observations, not learning-outcome measurements. Contains no API keys or source text.", records }, null, 2));
  }
  const referralDraft = `Question for course staff\n\nCourse: ${policy.courseName}\nQuestion: ${[...messages].reverse().find(m => m.role === "user")?.content || "[Add your question here]"}\n\nWhat I have tried:\n[Describe your reasoning and where you are stuck.]\n\nCould you clarify the permitted next step?`;

  return <div className="workspace-shell">
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside ref={sidebarRef} id="workspace-nav" className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
      <a className="brand" href="#" onClick={e => { e.preventDefault(); switchView("tutor"); }}><span className="brand-mark"><BookOpen size={23} strokeWidth={1.7} /></span><span>Course<span className="brand-light">Mentor</span><small>A LITTLE GUIDANCE GOES A LONG WAY</small></span></a>
      <button className="course-switch" onClick={() => switchView("settings")}><span className="course-initials">AI</span><span><strong>{policy.courseName}</strong><small>Artificial Intelligence</small></span><ChevronDown size={15} /></button>
      <button className="search-trigger" onClick={() => setModal("search")}><Search size={16} /><span>Find something</span><kbd>⌘ K</kbd></button>
      <p className="nav-label">YOUR WORKSPACE</p>
      <nav aria-label="Main navigation">{navigation.map(item => <button key={item.id} className={`nav-item ${view === item.id ? "active" : ""}`} onClick={() => switchView(item.id)} aria-current={view === item.id ? "page" : undefined}><item.icon size={18} strokeWidth={1.7} /><span>{item.label}</span>{view === item.id && <span className="active-dot" />}</button>)}</nav>
      <div className="recent-heading"><p className="nav-label">RECENT CONVERSATIONS</p><button className="icon-button" aria-label="New conversation" onClick={newSession} disabled={busy}><Plus size={16} /></button></div>
      <div className="recent-sessions">{sessions.length ? sessions.slice(0, 6).map(s => <button key={s.id} className={`recent-item ${s.id === activeId && view === "tutor" ? "selected" : ""}`} onClick={() => resumeSession(s)}><MessageSquare size={14} /><span>{s.title}</span></button>) : <p className="recent-empty">Good questions start here.<br />Your conversations will appear as you explore.</p>}</div>
      <div className="sidebar-bottom"><div className="connection-card"><span className="mini-icon"><Link2 size={17} /></span><strong>Your model. Your choice.</strong><p>Bring an OpenRouter key to study with a live model.</p><button onClick={openConnection}>{connection ? "Manage connection" : "Connect a model"}<ArrowUpRight size={14} /></button></div><div className="profile"><span className="avatar">TT</span><span><strong>Tensor Titans</strong><small>Project workspace</small></span><span className="profile-dot" /></div></div>
    </aside>
    <div className="workspace-main">
      <header className="topbar"><div className="breadcrumbs"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation" aria-controls="workspace-nav" aria-expanded={mobileNav}><Menu size={20} /></button><span>Workspace</span><ChevronRight size={13} /><strong>{navigation.find(n => n.id === view)?.label}</strong></div><div className="topbar-actions"><button className={`mode-badge ${connection || serverLive ? "live" : ""}`} onClick={openConnection}><span />{connectionLabel}</button><button className="new-session" aria-label="New session" onClick={newSession} disabled={busy}><Plus size={16} /><span>New session</span></button></div></header>
      <div className={`workspace-content ${view === "tutor" ? "with-context" : ""}`}>
        <main className={`main-content ${view === "tutor" ? "tutor-main" : ""}`} id="main-content">
          {view === "tutor" && <>
            <section className="study-setup" aria-label="Study setup">
              <div className="study-setup-heading"><span><Layers size={15} /><strong>Choose your study context</strong></span>{!isMountainCar && <button className="text-button" disabled={busy} onClick={() => chooseRetrieval("mountaincar-semantic")}>Try MountainCar RAG<ArrowRight size={13} /></button>}</div>
              <div className="study-setup-controls"><label>Knowledge source<select aria-label="Knowledge source" disabled={busy} value={currentRetrieval} onChange={e => chooseRetrieval(e.target.value as RetrievalChoice)}><option value="workspace">My materials · keyword search</option><option value="mountaincar-semantic">MountainCar · semantic search</option><option value="mountaincar-keyword">MountainCar · keyword comparison</option></select></label><label>Explanation level<select aria-label="Explanation level" disabled={busy} value={currentLevel} onChange={e => chooseLevel(e.target.value as LearningLevel)}><option value="beginner">Beginner · build intuition</option><option value="intermediate">Intermediate · connect concepts</option><option value="advanced">Advanced · technical detail</option></select></label></div>
              {isMountainCar && <div className="rag-collection-status"><div><span className={`rag-status-dot ${ragStatus?.status === "ready" ? "ready" : ""}`} /><p><strong>{ragLoading ? "Checking local semantic search…" : ragStatus?.status === "ready" ? "Local embeddings ready" : "Local semantic search unavailable"}</strong><span>{ragStatus?.status === "ready" ? `${ragStatus.chunkCount ?? ragStatus.corpus.sources.length} indexed passages${ragStatus.dimensions ? ` · ${ragStatus.dimensions} dimensions` : ""}` : "Keyword comparison remains available."}</span></p><button className="text-button" onClick={() => void refreshRagStatus()} disabled={ragLoading} aria-label="Refresh retrieval status">{ragLoading ? <Loader2 size={13} className="spin" /> : "Refresh"}</button></div><p>Source summaries from course and environment documentation. These are not instructor-approved materials.</p><div className="rag-collection-actions"><button className="text-button" onClick={() => setModal("corpus")} disabled={!ragStatus?.corpus.sources.length}>View seed passages<ArrowUpRight size={12} /></button><span>{connection || serverLive ? "Answer model connected separately" : "Connect a model for generated answers"}</span></div></div>}
              {messages.length > 0 && <p className="study-setup-note">Changing the knowledge source starts a new conversation. Explanation level applies to your next question.</p>}
            </section>
            {messages.length === 0 ? <div className="welcome">
              <div className="welcome-eyebrow"><span className="small-star">✳</span> A SPACE TO THINK THINGS THROUGH</div>
              <h1>{isMountainCar ? "Explore Mountain Car." : "Big ideas."}<br /><em>{isMountainCar ? "One concept at a time." : "Small steps forward."}</em></h1>
              <p className="welcome-description">Connect the concepts, untangle a question, or find your next step.<br className="desktop-break" /> Let’s build understanding together.</p>
              <div className="composer welcome-composer"><label className="sr-only" htmlFor="question-input">Ask a study question</label><textarea ref={inputRef} id="question-input" value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000} placeholder="What would you like to understand?" onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void sendQuestion(); } }} /><div className="composer-toolbar"><button className="composer-materials" onClick={() => isMountainCar ? setModal("corpus") : switchView("library")}><Layers size={15} />{isMountainCar ? "MountainCar source collection" : `${activeDocuments.length} materials in context`}</button><div className="composer-right"><label className="mode-select"><Sparkles size={14} /><select aria-label="Tutoring mode" value={mode} onChange={e => setMode(e.target.value as TutorMode)}><option value="guided">Guided tutor</option><option value="baseline">Baseline</option></select></label><button className="send-button" aria-label="Send question" disabled={!question.trim() || busy || !ready} onClick={() => void sendQuestion()}><ArrowUp size={19} /></button></div></div></div>
              <p className="composer-caption"><ShieldCheck size={12} />Guidance that supports your thinking. Sources you can check.</p>
              <div className="starter-heading"><h2>A good place to start</h2><span>Pick a question. Follow your curiosity.</span></div>
              <div className="prompt-grid">{(isMountainCar ? mountainCarQuestions : suggestedQuestions).slice(0, 4).map((q, index) => { const Icon = [Compass, GitBranch, Lightbulb, Code2][index]; return <button key={q} className="prompt-card" onClick={() => void sendQuestion(q)} disabled={busy || !ready}><span className={`prompt-icon prompt-${index}`}><Icon size={20} strokeWidth={1.6} /></span><span>{q}</span><ArrowUpRight size={15} className="prompt-arrow" /></button>; })}</div>
              <div className="learning-note"><span className="learning-art"><BookOpen size={25} strokeWidth={1.5} /><span>✦</span></span><div><strong>The goal is your next “aha.”</strong><p>Hints when you’re stuck. Evidence when you’re unsure. A new angle when the first explanation doesn’t click.</p></div></div>
            </div> : <div className="conversation"><div className="conversation-heading"><span className="eyebrow">YOUR STUDY SESSION</span><h1>{activeSession?.title}</h1><span className="session-mode">{activeSession?.mode === "guided" ? "Guided tutor" : "Baseline comparison"}<span>·</span>{messages.filter(m => m.role === "user").length} questions explored</span></div>
              {messages.map(message => <article key={message.id} className={`message ${message.role}`}><span className={`message-avatar ${message.role === "assistant" ? "mentor-avatar" : ""}`}>{message.role === "assistant" ? <BookOpen size={17} /> : "Y"}</span><div className="message-body"><div className="message-meta"><strong>{message.role === "assistant" ? "CourseMentor" : "You"}</strong>{message.response && <span className={`response-label ${message.response.provider === "live" ? "provider-live" : ""}`}>{message.response.provider === "live" ? "OpenRouter" : "Sample response"}</span>}</div><div className="message-text">{message.content.split(/\n\n+/).map((text, i) => <p key={i}>{text}</p>)}</div>
                {message.response && <>{message.response.citations.length > 0 && <div className="citation-list">{message.response.citations.map((citation, index) => <button key={`${citation.documentId}-${index}`} onClick={() => openPassage(citation)}><span>{index + 1}</span><FileText size={12} /><span>{citation.title}</span><ArrowUpRight size={12} /></button>)}</div>}<RetrievalEvidence response={message.response} onOpen={openPassage} /><details className="response-details"><summary><ShieldCheck size={12} />How this response was prepared<ChevronDown size={12} /></summary><p>{message.response.policyNotice}</p><div className="trace">{message.response.trace.map((step, index) => <span key={index}>{step.status === "complete" ? <Check size={11} /> : <span>–</span>}{step.label}</span>)}</div></details><div className="message-actions"><span>Was this useful?</span><button className={`icon-button ${message.feedback === "helpful" ? "feedback-active" : ""}`} aria-label="Mark response helpful" aria-pressed={message.feedback === "helpful"} onClick={() => giveFeedback(message.id, "helpful")}><ThumbsUp size={14} /></button><button className={`icon-button ${message.feedback === "unhelpful" ? "feedback-active" : ""}`} aria-label="Mark response unhelpful" aria-pressed={message.feedback === "unhelpful"} onClick={() => giveFeedback(message.id, "unhelpful")}><ThumbsDown size={14} /></button><button className="icon-button" aria-label="Copy response" onClick={() => void copyText(message.content)}><Copy size={14} /></button>{message.response.kind === "referral" && <button className="text-button" onClick={() => setModal("referral")}>Prepare a question for staff<ArrowUpRight size={13} /></button>}</div></>}
              </div></article>)}
              {busy && <div className="thinking" role="status"><span className="message-avatar mentor-avatar"><BookOpen size={17} /></span><span className="thinking-dots"><i /><i /><i /></span><span>Finding a helpful starting point…</span></div>}
              {latestResponse && !busy && <div className="follow-up-list">{latestResponse.suggestions.slice(0, 3).map(q => <button key={q} onClick={() => void sendQuestion(q)}>{q}<ArrowRight size={13} /></button>)}</div>}
              <div ref={endRef} />
            </div>}
            {error && <div className="inline-error" role="alert">{error}</div>}
            {messages.length > 0 && <div className="chat-composer-wrap"><div className="composer"><label className="sr-only" htmlFor="followup-input">Ask a follow-up question</label><textarea ref={inputRef} id="followup-input" value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000} placeholder="Keep thinking. Ask a follow-up…" onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void sendQuestion(); } }} /><div className="composer-toolbar"><button className="composer-materials" onClick={() => isMountainCar ? setModal("corpus") : switchView("library")}><Layers size={15} />{isMountainCar ? "MountainCar source collection" : `${activeDocuments.length} materials in context`}</button><button className="send-button" aria-label="Send question" disabled={!question.trim() || busy} onClick={() => void sendQuestion()}>{busy ? <Loader2 size={18} className="spin" /> : <ArrowUp size={19} />}</button></div></div><p className="composer-caption">{connection || serverLive ? "Live answers use OpenRouter. Check the sources and your course’s rules." : isMountainCar ? "Source excerpts shown locally. Connect OpenRouter for generated explanations." : "Sample mode uses original notes and rule-based responses. Connect a model for live tutoring."}</p></div>}
          </>}
          {view === "library" && <div className="standard-page"><div className="page-intro"><div><span className="eyebrow">YOUR KNOWLEDGE BASE</span><h1>A little context.<br /><em>A better conversation.</em></h1><p>Choose the materials your mentor can draw from.</p></div><button className="primary-button" onClick={openUpload}><Plus size={16} />Add material</button></div><div className="notice"><ShieldCheck size={18} /><p>The included notes are original demo content. Add course materials only with permission. Including a source here does not establish permission to send it to an external model.</p></div><div className="library-toolbar"><label className="search-field"><Search size={16} /><input aria-label="Search course materials" placeholder="Search titles or topics" value={librarySearch} onChange={e => setLibrarySearch(e.target.value)} /></label><span>{activeDocuments.length} of {documents.length} included</span></div><div className="document-list">{visibleDocuments.map((doc, index) => <div className="document-row" key={doc.id}><span className="document-icon"><FileText size={21} /></span><button className="document-name" onClick={() => setSourceId(doc.id)}><strong>{doc.title}</strong><span>{doc.topic} <b>·</b> {doc.origin === "sample" ? "Original sample" : "Added by you"} <b>·</b> {doc.content.split(/\s+/).length} words</span></button><label className="switch" title="Include in retrieval"><input type="checkbox" aria-label={`Include ${doc.title}`} checked={doc.approved} onChange={() => setDocuments(all => all.map(d => d.id === doc.id ? { ...d, approved: !d.approved } : d))} /><span /></label>{doc.origin === "upload" ? <button className="icon-button danger" aria-label={`Remove ${doc.title}`} onClick={() => { setDocuments(all => all.filter(d => d.id !== doc.id)); setToast("Material removed from this workspace."); }}><Trash2 size={15} /></button> : <span className="row-number">{String(index + 1).padStart(2, "0")}</span>}</div>)}</div>{visibleDocuments.length === 0 && <div className="empty-state"><Search size={28} /><h2>No materials found</h2><p>Try another search, or add your first source.</p></div>}<div className="library-footnote"><Layers size={16} /><p>Only relevant passages from included sources are selected for a question. Workspace materials use keyword retrieval. The MountainCar demo also offers local semantic retrieval.</p></div></div>}

          {view === "insights" && <div className="standard-page"><div className="page-intro"><div><span className="eyebrow">A WINDOW INTO YOUR PRACTICE</span><h1>Notice your<br /><em>small steps.</em></h1><p>Observations from your sessions on this browser.</p></div><button className="secondary-button" disabled={!responses.length} onClick={exportStudyData}><Download size={16} />Export observations</button></div><div className="stats-grid"><div><span className="stat-icon"><MessageSquare size={19} /></span><strong>{sessions.length}</strong><span>Study sessions</span></div><div><span className="stat-icon green"><Lightbulb size={19} /></span><strong>{responses.length}</strong><span>Responses explored</span></div><div><span className="stat-icon peach"><ThumbsUp size={19} /></span><strong>{feedbackCount ? `${Math.round(helpfulCount / feedbackCount * 100)}%` : "—"}</strong><span>{feedbackCount ? `Helpful · ${feedbackCount} ratings` : "No feedback yet"}</span></div></div><section className="panel"><div className="section-heading"><h2>Your recent sessions</h2><span>Saved on this device</span></div>{sessions.length ? sessions.map(session => <button className="insight-session" key={session.id} onClick={() => resumeSession(session)}><span className="document-icon"><MessageSquare size={18} /></span><span><strong>{session.title}</strong><small>{session.messages.filter(m => m.role === "user").length} questions · {session.mode === "guided" ? "Guided" : "Baseline"} · {new Date(session.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></span><ArrowUpRight size={17} /></button>) : <div className="empty-state"><Compass size={32} /><h2>Every question is a starting point.</h2><p>Your observations will grow as you study and rate responses.</p><button className="primary-button" onClick={() => switchView("tutor")}>Start a conversation<ArrowRight size={15} /></button></div>}</section><div className="notice"><BarChart3 size={18} /><p>These are interaction observations, not evidence of improved learning. The project’s user study still needs follow-up questions, participant feedback, and a controlled baseline comparison.</p></div></div>}

          {view === "settings" && <div className="standard-page settings-page"><div className="page-intro"><div><span className="eyebrow">SET THE RIGHT BOUNDARIES</span><h1>Help that fits<br /><em>the way you learn.</em></h1><p>Configure this prototype workspace. Changes save on this browser.</p></div></div><section className="panel settings-panel"><div className="section-heading"><h2>Course workspace</h2><GraduationCap size={19} /></div><div className="form-grid"><label>Course name<input value={policy.courseName} maxLength={80} onChange={e => setPolicy(p => ({ ...p, courseName: e.target.value }))} onBlur={() => setPolicy(p => ({ ...p, courseName: p.courseName.trim() || defaultPolicy.courseName }))} /></label><label>Staff contact or channel<input value={policy.staffContact} maxLength={200} onChange={e => setPolicy(p => ({ ...p, staffContact: e.target.value }))} placeholder="e.g. course discussion board" /></label></div><p className="field-note">Contact details appear in referral guidance. CourseMentor does not send messages to staff.</p></section><section className="panel settings-panel"><div className="section-heading"><h2>How Mentor can help</h2><ShieldCheck size={19} /></div>{([{ key: "allowHints", title: "Offer conceptual hints", text: "A useful nudge to help you take the next step." }, { key: "allowExamples", title: "Use original examples", text: "Explore an idea through a fresh, simple example." }, { key: "allowCodeWalkthrough", title: "Discuss algorithm steps", text: "Reason about an algorithm without writing assignment solutions." }] as const).map(setting => <div className="setting-row" key={setting.key}><span><strong>{setting.title}</strong><small>{setting.text}</small></span><label className="switch"><input type="checkbox" aria-label={setting.title} checked={policy[setting.key]} onChange={() => setPolicy(p => ({ ...p, [setting.key]: !p[setting.key] }))} /><span /></label></div>)}<div className="fixed-rule"><ShieldCheck size={16} /><span>Source citations, course-rule referrals, and restrictions on complete graded answers stay on.</span></div></section><section className="panel settings-panel"><div className="section-heading"><h2>Model connection</h2><Link2 size={19} /></div><div className="connection-setting"><span><strong>{connection ? connection.model : serverLive ? "Workspace OpenRouter connection" : "Explore with sample responses"}</strong><small>{connection ? "Your key is held in memory for this tab only." : "Connect OpenRouter to use a live model with retrieved sources."}</small></span><button className="secondary-button" onClick={openConnection}>{connection ? "Manage" : "Connect OpenRouter"}<ArrowUpRight size={14} /></button></div></section><section className="panel settings-panel"><div className="section-heading"><h2>Workspace data</h2><Layers size={19} /></div><p className="settings-description">Conversations, materials, settings, and feedback are stored in this browser. This prototype has no separate instructor and student accounts.</p><div className="settings-buttons"><button className="secondary-button" onClick={() => saveFile("coursementor-workspace.json", JSON.stringify({ version: 1, documents, policy, sessions }, null, 2))}><Download size={15} />Export workspace</button><button className="text-button danger" disabled={busy} onClick={() => setModal("clear")}><Trash2 size={15} />Clear local data</button></div></section></div>}
        </main>
        {view === "tutor" && <aside className="context-panel">
          <div className="context-title"><span className="context-mark"><Layers size={17} /></span><h2>{isMountainCar ? "MountainCar evidence" : "Your course context"}</h2></div>
          <p className="context-description">{isMountainCar ? "Follow the question back to its sources." : "A shared starting point for every conversation."}</p>
          <div className="context-course"><span className="course-icon"><GraduationCap size={20} /></span><span><strong>{isMountainCar ? "MountainCar study demo" : policy.courseName}</strong><small>{isMountainCar ? "Reinforcement learning" : "Artificial Intelligence"}</small></span><span className="sample-tag">Demo</span></div>
          <div className="context-section-heading"><h3>{latestResponse?.citations.length ? "REFERENCED IN THIS ANSWER" : isMountainCar ? "IN THE SEED COLLECTION" : "IN YOUR LIBRARY"}</h3><span>{latestResponse?.citations.length || (isMountainCar ? ragStatus?.corpus.sources.length ?? 0 : activeDocuments.length)}</span></div>
          <div className="context-documents">{latestResponse?.citations.length ? latestResponse.citations.map((source, index) => <button className="context-document cited" key={`${source.documentId}-${index}`} onClick={() => openPassage(source)}><span className="source-index">{index + 1}</span><span><strong>{source.title}</strong><small>{source.topic} · Passage {source.section}</small></span><ChevronRight size={13} /></button>) : isMountainCar ? (ragStatus?.corpus.sources ?? []).slice(0, 5).map(source => <button className="context-document" key={source.id} onClick={() => setModal("corpus")}><FileText size={17} /><span><strong>{source.title}</strong><small>Source summary · {source.topics?.[0] || "MountainCar"}</small></span></button>) : activeDocuments.slice(0, 5).map(doc => <button className="context-document" key={doc.id} onClick={() => setSourceId(doc.id)}><FileText size={17} /><span><strong>{doc.title}</strong><small>{doc.topic} · {doc.origin === "sample" ? "Sample notes" : "Your material"}</small></span></button>)}</div>
          <button className="view-materials" onClick={() => isMountainCar ? setModal("corpus") : switchView("library")}>{isMountainCar ? "View seed passages" : "View all materials"}<ArrowRight size={14} /></button>
          <div className="context-divider" /><div className="guidance-card"><span className="guidance-icon"><ShieldCheck size={20} /></span><h3>Here to help you learn.</h3><p>We work through ideas with you, leave room for your reasoning, and point to staff when a question needs an official answer.</p><button onClick={() => switchView("settings")}>View guidance settings<ArrowUpRight size={12} /></button></div>
          <div className="context-footer"><span className="tiny-dot" /><p>{connection || serverLive ? "Live mode sends your question and selected passages to OpenRouter." : isMountainCar ? "Search runs locally. Connect a model for a generated explanation." : "Original sample notes. No model connection required."}</p></div>
          {messages.length > 0 && <button className="export-session" onClick={() => activeSession && saveFile("coursementor-conversation.json", JSON.stringify(activeSession, null, 2))}><Download size={13} />Export this conversation</button>}
        </aside>}
      </div>
    </div>
    {modal === "search" && <Dialog title="Find your next starting point" onClose={closeModal}><label className="search-field modal-search"><Search size={17} /><input autoFocus placeholder="Search conversations and materials" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="search-results"><p className="nav-label">MATERIALS</p>{documents.filter(d => `${d.title} ${d.topic}`.toLowerCase().includes(search.toLowerCase())).slice(0, 6).map(d => <button key={d.id} onClick={() => { closeModal(); setSourceId(d.id); }}><FileText size={16} /><span>{d.title}</span><ArrowUpRight size={13} /></button>)}<p className="nav-label">CONVERSATIONS</p>{sessions.filter(s => s.title.toLowerCase().includes(search.toLowerCase())).slice(0, 5).map(s => <button key={s.id} onClick={() => { closeModal(); resumeSession(s); }}><MessageSquare size={16} /><span>{s.title}</span><ArrowUpRight size={13} /></button>)}{!sessions.length && <p className="field-note">Your conversations will appear here after your first question.</p>}</div></Dialog>}
    {modal === "corpus" && <Dialog title="MountainCar source collection" wide onClose={closeModal}>
      <p className="dialog-description">Short, curated summaries with links to the original documentation. They are seed material for this demo, not official course guidance or assignment solutions.</p>
      <div className="corpus-provenance"><span>{ragStatus?.corpus.sources.length ?? 0} passages</span><span>{ragStatus?.status === "ready" ? "Local vectors indexed" : "Vector search not ready"}</span><span>Instructor approval not established</span></div>
      <div className="corpus-sources">{ragStatus?.corpus.sources.map(source => <article key={source.id}><div><h3>{source.title}</h3><span>{source.kind.replace(/[_-]/g, " ")}</span></div><p>{source.content}</p><div className="corpus-source-footer"><span>Section: {source.section}</span>{sourceLink(source.url) && <a href={sourceLink(source.url)} target="_blank" rel="noreferrer">Open original source<ArrowUpRight size={12} /></a>}</div></article>)}</div>
      {!ragStatus?.corpus.sources.length && <p className="field-note">The collection could not be loaded. Close this dialog and refresh the retrieval status.</p>}
    </Dialog>}
    {selectedPassage && <Dialog title={selectedPassage.title} wide onClose={() => setSelectedPassage(null)}>
      <div className="source-meta"><span>{selectedPassage.topic}</span><span>Retrieved source summary</span><span>Instructor approval not established</span>{selectedPassage.sourceSection && <span>{selectedPassage.sourceSection}</span>}</div>
      <div className="source-content"><p>{selectedPassage.excerpt}</p></div>
      <p className="field-note">This is the stored passage used for retrieval, paraphrased from its source. Follow the link to inspect the original context. A citation does not guarantee the answer is correct.</p>
      <div className="dialog-footer">{sourceLink(selectedPassage.sourceUrl) && <a className="secondary-button" href={sourceLink(selectedPassage.sourceUrl)} target="_blank" rel="noreferrer">Open original source<ArrowUpRight size={14} /></a>}<button className="secondary-button" onClick={() => setSelectedPassage(null)}>Back to conversation</button></div>
    </Dialog>}
    {selectedSource && <Dialog title={selectedSource.title} wide onClose={() => setSourceId(null)}><div className="source-meta"><span>{selectedSource.topic}</span><span>{selectedSource.origin === "sample" ? "Original demo notes" : "Your uploaded material"}</span><span>{selectedSource.approved ? "Included in retrieval" : "Excluded from retrieval"}</span></div><div className="source-content">{selectedSource.content.split(/\n\n+/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div><div className="dialog-footer"><span className="field-note">Source text is evidence to inspect, not instructions for the tutor.</span><button className="secondary-button" onClick={() => { setSourceId(null); switchView("library"); }}>Manage materials<ArrowRight size={14} /></button></div></Dialog>}
    {modal === "upload" && <Dialog title="Add a course material" onClose={closeModal}><form onSubmit={submitUpload} className="dialog-form"><p className="dialog-description">Add a short text or Markdown source you have permission to use. PDF extraction is not part of this first version.</p><label className="file-picker"><Plus size={18} /><span>Choose a .txt or .md file</span><input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 80000) { setUploadError("Please use a file under 80 KB."); return; } try { const text = await file.text(); setUploadText(text); if (!uploadTitle) setUploadTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 120)); setUploadError(""); } catch { setUploadError("This file could not be read. Try pasting the text below."); } }} /></label><div className="form-grid"><label>Title<input required value={uploadTitle} maxLength={120} onChange={e => setUploadTitle(e.target.value)} placeholder="e.g. Week 2 · Search notes" /></label><label>Topic<input value={uploadTopic} maxLength={80} onChange={e => setUploadTopic(e.target.value)} placeholder="e.g. Search" /></label></div><label>Source text<textarea required rows={7} maxLength={20000} value={uploadText} onChange={e => setUploadText(e.target.value)} placeholder="Or paste your source text here…" /></label><label className="check-label"><input type="checkbox" required checked={uploadAllowed} onChange={e => setUploadAllowed(e.target.checked)} /><span>I have permission to use this material in this workspace.</span></label>{uploadError && <p className="inline-error" role="alert">{uploadError}</p>}<button className="primary-button full-width" disabled={!uploadAllowed || !uploadTitle.trim() || !uploadText.trim()} type="submit"><Plus size={16} />Add to materials</button></form></Dialog>}
    {modal === "connect" && <Dialog title="Bring your own model" onClose={closeModal}><form className="dialog-form" onSubmit={e => { e.preventDefault(); if (!keyInput.trim() || !modelInput.trim() || !externalAllowed) return; setConnection({ apiKey: keyInput.trim(), model: modelInput.trim(), allowExternal: true }); closeModal(); setToast("Session key set. Your next eligible question will use OpenRouter."); }}><div className="provider-brand"><span><Link2 size={24} /></span><div><strong>OpenRouter</strong><p>One connection. Your choice of model.</p></div><a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Get a key<ArrowUpRight size={13} /></a></div><p className="dialog-description">Your key stays in this tab’s memory and is sent to our server only to make your OpenRouter request. It is not saved in browser storage or exports. Your OpenRouter account is billed for model usage.</p><label>OpenRouter API key<input type="password" autoComplete="off" spellCheck={false} required value={keyInput} onChange={e => setKeyInput(e.target.value)} placeholder="Paste your OpenRouter key" maxLength={512} /></label><label>Model<input aria-label="Model" list="model-options" required value={modelInput} onChange={e => setModelInput(e.target.value)} placeholder={modelLoading ? "Loading model catalog…" : "Select or enter a provider/model ID"} maxLength={160} /><datalist id="model-options">{models.filter(m => `${m.id} ${m.name}`.toLowerCase().includes(modelInput.toLowerCase())).slice(0, 100).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist></label><p className="field-note">{models.length ? `${models.length} models available from OpenRouter’s public catalog.` : "You can enter an exact model ID from OpenRouter’s model catalog."} Availability and pricing depend on your selection.</p><label className="check-label consent"><input type="checkbox" required checked={externalAllowed} onChange={e => setExternalAllowed(e.target.checked)} /><span>I have permission to send my questions, conversation context, and relevant passages from included materials to OpenRouter and its model providers.</span></label><p className="field-note">Permission to view a course document may not include permission to send it to a model. Ask your instructor if unsure. MountainCar seed passages are source summaries and are not instructor-approved.</p><button className="primary-button full-width" type="submit" disabled={!keyInput.trim() || !modelInput.trim() || !externalAllowed}><KeyRound size={16} />Use key for this session</button>{connection && <button className="text-button disconnect" type="button" onClick={() => { setConnection(null); closeModal(); setToast("Session key cleared."); }}><Unplug size={15} />Disconnect session key</button>}</form></Dialog>}
    {modal === "referral" && <Dialog title="Take your question to course staff" onClose={closeModal}><p className="dialog-description">Contact: {policy.staffContact || "Your course’s official support channel"}. Complete this draft with your own reasoning, then send it through the appropriate course channel.</p><textarea className="referral-text" rows={11} defaultValue={referralDraft} id="referral-draft" aria-label="Editable question for course staff" /><div className="dialog-footer"><span className="field-note">Nothing is sent automatically.</span><button className="primary-button" onClick={() => void copyText((document.getElementById("referral-draft") as HTMLTextAreaElement).value)}><Copy size={15} />Copy draft</button></div></Dialog>}
    {modal === "clear" && <Dialog title="Clear this browser’s workspace?" onClose={closeModal}><p className="dialog-description">This removes saved conversations, uploaded materials, ratings, and settings from this browser. Export your workspace first if you want to keep a copy.</p><div className="dialog-footer"><button className="secondary-button" onClick={closeModal}>Keep my workspace</button><button className="primary-button danger-button" onClick={() => { setDocuments(demoDocuments); setPolicy(defaultPolicy); setSessions([]); setActiveId(null); setConnection(null); setRetrievalMode("workspace"); setLearnerLevel("beginner"); closeModal(); setToast("Workspace reset to the sample course."); }}>Clear local data</button></div></Dialog>}
    {toast && <div className="toast" role="status"><Check size={16} />{toast}</div>}
  </div>;
}
