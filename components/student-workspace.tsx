"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, BookOpen, ChevronDown, Compass, FileText, GraduationCap, Lightbulb, Loader2, MessageSquare, Plus, RefreshCw, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import type { ChatMessage, RetrievedPassage, TutorResponse } from "@/lib/course-types";

const STORAGE_KEY = "coursementor.student.v1";
const UNAVAILABLE = "Your course tutor is not ready yet. Please contact your course administrator.";
type CourseStatus = { ready: boolean; courseName: string };
type Conversation = { id: string; title: string; messages: ChatMessage[]; updatedAt: string };
const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const safeLink = (value?: string) => {
  try { const url = new URL(value || ""); return ["https:", "http:"].includes(url.protocol) ? url.href : undefined; } catch { return undefined; }
};
const startingPoints = [
  { title: "Understand a concept", text: "Help me understand ", icon: Lightbulb },
  { title: "Find a starting point", text: "I'm stuck on the idea of ", icon: Compass },
  { title: "Connect two ideas", text: "What is the connection between ", icon: Sparkles },
];

function SourceDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close); closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]') ?? [])];
    items()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key === "Tab") {
        const all = items(), first = all[0], last = all[all.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = oldOverflow; document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, []);
  return <div className="student-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><div ref={panel} className="student-modal" role="dialog" aria-modal="true" aria-labelledby="student-dialog-title"><div className="student-modal-heading"><h2 id="student-dialog-title">{title}</h2><button className="student-icon" aria-label="Close dialog" onClick={close}><X size={20} /></button></div>{children}</div></div>;
}

export default function StudentWorkspace() {
  const [course, setCourse] = useState<CourseStatus>({ ready: false, courseName: "Your course" });
  const [loadingCourse, setLoadingCourse] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [passage, setPassage] = useState<RetrievedPassage | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);
  const storageFailed = useRef(false);
  const active = conversations.find(conversation => conversation.id === activeId);
  const messages = active?.messages ?? [];
  const lastResponse = [...messages].reverse().find(message => message.response)?.response;

  async function refreshCourse() {
    setLoadingCourse(true);
    try {
      const response = await fetch("/api/student/status", { cache: "no-store" });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json() as Partial<CourseStatus>;
      if (typeof data.ready !== "boolean" || typeof data.courseName !== "string") throw new Error("Unavailable");
      setCourse({ ready: data.ready, courseName: data.courseName || "Your course" });
    } catch { setCourse(previous => ({ ...previous, ready: false })); }
    finally { setLoadingCourse(false); }
  }

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved?.version === 1 && Array.isArray(saved.conversations)) {
        const loaded: Conversation[] = saved.conversations
          .filter((item: Conversation) => item && typeof item.id === "string" && typeof item.title === "string" && Array.isArray(item.messages))
          .slice(0, 20)
          .map((item: Conversation) => ({ id: item.id, title: item.title, messages: item.messages, updatedAt: item.updatedAt }));
        setConversations(loaded);
        if (loaded.some(item => item.id === saved.activeId)) setActiveId(saved.activeId);
      }
    } catch { setStorageWarning("Your saved conversations could not be loaded. You can still study in this tab."); }
    setReady(true);
    void refreshCourse();
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, conversations, activeId })); }
    catch { if (!storageFailed.current) { storageFailed.current = true; setStorageWarning("Browser storage is full or unavailable. New conversations will last only in this tab."); } }
  }, [conversations, activeId, ready]);
  useEffect(() => { if (messages.length) bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length, busy]);

  function newConversation() {
    if (busyRef.current) return;
    setActiveId(null); setQuestion(""); setError(""); setHistoryOpen(false); input.current?.focus();
  }
  function resume(conversation: Conversation) {
    if (busyRef.current) return;
    setActiveId(conversation.id); setQuestion(""); setError(""); setHistoryOpen(false);
  }
  function feedback(messageId: string, value: "helpful" | "unhelpful") {
    setConversations(all => all.map(conversation => conversation.id !== activeId ? conversation : { ...conversation, messages: conversation.messages.map(message => message.id === messageId ? { ...message, feedback: message.feedback === value ? undefined : value } : message) }));
  }

  async function ask(value = question) {
    const text = value.trim();
    if (!text || text.length > 2_000 || busyRef.current || !ready || !course.ready) return;
    busyRef.current = true; setBusy(true); setError(""); setQuestion("");
    const id = activeId ?? uuid();
    const userMessage: ChatMessage = { id: uuid(), role: "user", content: text, createdAt: stamp() };
    const history = messages.slice(-24).map(message => ({ role: message.role, content: message.content.slice(0, 6_000) }));
    if (activeId) setConversations(all => all.map(item => item.id === id ? { ...item, messages: [...item.messages, userMessage], updatedAt: stamp() } : item));
    else setConversations(all => [{ id, title: text.length > 72 ? `${text.slice(0, 69)}…` : text, messages: [userMessage], updatedAt: stamp() }, ...all].slice(0, 20));
    setActiveId(id);
    try {
      const response = await fetch("/api/student/tutor", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, learnerLevel: "beginner", mode: "guided", history }),
      });
      const result = await response.json() as TutorResponse & { error?: string };
      if (!response.ok || typeof result.message !== "string" || !Array.isArray(result.citations)) throw new Error(result.error || "Your tutor could not answer just now. Please try again.");
      const assistant: ChatMessage = { id: uuid(), role: "assistant", content: result.message, createdAt: stamp(), response: result };
      setConversations(all => all.map(item => item.id === id ? { ...item, messages: [...item.messages, assistant], updatedAt: stamp() } : item));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Your tutor could not answer just now. Please try again.");
      setQuestion(text);
      setConversations(all => all.map(item => item.id === id ? { ...item, messages: item.messages.filter(message => message.id !== userMessage.id) } : item));
    } finally { busyRef.current = false; setBusy(false); }
  }

  return <div className="student-app">
    <header className="student-header"><a href="/student" className="student-brand"><span><GraduationCap size={26} /></span><div>CourseMentor<small>A LITTLE GUIDANCE. A DEEPER UNDERSTANDING.</small></div></a><nav aria-label="Student navigation"><span className="student-header-course">{course.courseName}</span><a href="/admin">Admin<ArrowUpRight size={12} /></a></nav></header>
    <div className="student-layout">
      <aside className="student-sidebar" aria-label="Conversations">
        <div className="student-course-label"><span className="student-course-icon"><BookOpen size={20} /></span><div><span>YOUR STUDY SPACE</span><h2>{course.courseName}</h2></div></div>
        <button className="student-new" onClick={newConversation} disabled={busy}><Plus size={17} />New conversation</button>
        <button className="student-history-toggle" onClick={() => setHistoryOpen(value => !value)} aria-expanded={historyOpen} aria-controls="student-recent"><MessageSquare size={15} />Recent conversations<ChevronDown size={14} /></button>
        <div id="student-recent" className={`student-recent ${historyOpen ? "is-open" : ""}`}><h3>RECENT CONVERSATIONS</h3>{conversations.length ? conversations.slice(0, 10).map(conversation => <button className={activeId === conversation.id ? "is-current" : ""} key={conversation.id} disabled={busy} onClick={() => resume(conversation)}><MessageSquare size={14} /><span>{conversation.title}</span></button>) : <p>Every question is a starting point. Your conversations will appear here.</p>}</div>
        <div className="student-sidebar-note"><Compass size={22} /><h3>One idea at a time.</h3><p>Ask what feels unclear.<br />Share what you have tried.<br />Keep the thinking your own.</p></div>
        <p className="student-sidebar-footer">Conversations are saved in this browser.</p>
      </aside>

      <main className="student-main">
        {storageWarning && <p className="student-notice" role="status">{storageWarning}</p>}
        {loadingCourse ? <p className="student-loading" role="status"><Loader2 size={15} className="student-spin" />Getting your course ready…</p> : !course.ready && <div className="student-alert" role="alert"><p>{UNAVAILABLE}</p><button onClick={() => void refreshCourse()} disabled={loadingCourse}>Try again<RefreshCw size={14} /></button></div>}

        {!messages.length ? <section className="student-welcome"><div className="student-welcome-icon"><Sparkles size={26} /></div><p className="student-eyebrow">A SPACE TO THINK IT THROUGH</p><h1>Big ideas.<br /><em>Small steps forward.</em></h1><p className="student-intro">Ask a question, untangle a concept,<br className="student-desktop-break" /> and discover your next step.</p></section> : <div className="student-conversation-heading"><span className="student-eyebrow">YOUR STUDY CONVERSATION</span><h1>{active?.title}</h1><p>{messages.filter(message => message.role === "user").length} {messages.filter(message => message.role === "user").length === 1 ? "question" : "questions"} explored</p></div>}

        {messages.length > 0 && <section className="student-messages" aria-label="Conversation" aria-live="polite">{messages.map(message => <article key={message.id} className={`student-message ${message.role}`}>
          <span className="student-message-avatar">{message.role === "assistant" ? <GraduationCap size={18} /> : "Y"}</span><div className="student-message-body"><div className="student-message-meta"><strong>{message.role === "assistant" ? "CourseMentor" : "You"}</strong>{message.response?.kind === "referral" && <span className="student-referral-label">Course staff can help</span>}</div><div className="student-message-content">{message.content}</div>
          {message.response && <>
            {message.response.citations.length > 0 && <details className="student-answer-sources"><summary><FileText size={13} />Sources<span>{message.response.citations.length}</span><ChevronDown size={13} /></summary><div className="student-citations">{message.response.citations.map((citation, index) => <button key={`${citation.documentId}-${index}`} onClick={() => setPassage(citation)}><span>{index + 1}</span><span>{citation.title}</span><ArrowUpRight size={12} /></button>)}</div></details>}
            <div className="student-feedback"><span>Was this useful?</span><button className={message.feedback === "helpful" ? "is-active" : ""} aria-label="Helpful response" aria-pressed={message.feedback === "helpful"} onClick={() => feedback(message.id, "helpful")}><ThumbsUp size={15} /></button><button className={message.feedback === "unhelpful" ? "is-active" : ""} aria-label="Unhelpful response" aria-pressed={message.feedback === "unhelpful"} onClick={() => feedback(message.id, "unhelpful")}><ThumbsDown size={15} /></button></div>
          </>}
          </div></article>)}</section>}
        {busy && <div className="student-thinking" role="status"><Loader2 size={17} className="student-spin" /><span>Thinking through your question…</span></div>}
        {error && <p className="student-alert" role="alert">{error}</p>}

        <div className={`student-composer-wrap ${messages.length ? "has-conversation" : ""}`}>
          <form className="student-composer" onSubmit={event => { event.preventDefault(); void ask(); }}><label className="sr-only" htmlFor="student-question">Ask a question</label><textarea ref={input} id="student-question" value={question} onChange={event => setQuestion(event.target.value)} placeholder={messages.length ? "Keep thinking. Ask a follow-up…" : "What would you like to understand?"} maxLength={2000} rows={3} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(); } }} /><div className="student-composer-bottom"><span><MessageSquare size={14} />Start with what feels unclear.</span><button type="submit" aria-label="Send question" disabled={!question.trim() || busy || !ready || !course.ready}>{busy ? <Loader2 size={19} className="student-spin" /> : <ArrowUp size={20} />}</button></div></form>
          <p className="student-composer-note">Your tutor can help you reason through ideas. Check important details with course staff.</p>
        </div>
        {!messages.length && <section className="student-starters"><h2>A few places to begin</h2><div className="student-prompt-grid">{startingPoints.map(prompt => <button key={prompt.title} disabled={busy || !course.ready} onClick={() => { setQuestion(prompt.text); input.current?.focus(); }}><span><prompt.icon size={19} /></span><strong>{prompt.title}</strong><ArrowUpRight size={14} /></button>)}</div></section>}
        {messages.length > 0 && lastResponse?.suggestions.length ? <div className="student-suggestions">{lastResponse.suggestions.slice(0, 3).map(suggestion => <button key={suggestion} disabled={busy || !course.ready} onClick={() => void ask(suggestion)}>{suggestion}<ArrowRight size={13} /></button>)}</div> : null}
        <div ref={bottom} />
      </main>
    </div>

    {passage && <SourceDialog title={passage.title} close={() => setPassage(null)}><p className="student-source-section">{passage.sourceSection || `Passage ${passage.section}`}</p><p className="student-exact-source">{passage.excerpt}</p><div className="student-dialog-footer">{safeLink(passage.sourceUrl) && <a className="student-secondary" href={safeLink(passage.sourceUrl)} target="_blank" rel="noreferrer">Open original source<ArrowUpRight size={14} /></a>}<button className="student-primary" onClick={() => setPassage(null)}>Back to conversation</button></div></SourceDialog>}
  </div>;
}
