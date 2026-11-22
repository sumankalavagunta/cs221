# CourseMentor AI design

CourseMentor separates course preparation from studying. The administrator owns sources, publication, the model connection, and assistance guidance. The student asks questions and receives explanations. This is a local prototype of the Tensor Titans proposal, not an official course service or a completed user study.

## Primary destinations

| Destination | User task | Exposed controls |
| --- | --- | --- |
| `/admin` | Prepare the course tutor | Model settings, source import, knowledge generation, review, publication/exclusion, and tutoring guidance. |
| `/student` | Understand course material | Ask, follow up, start/resume conversations, give feedback, and optionally inspect an answer's sources. |
| `/` | Inspect earlier experiments | Legacy browser-local workspace and fixed Mountain Car retrieval/tutoring comparisons. |

Keep the student experience focused. It has no API-key field, model selector, source-collection management, explanation-level switch, tutoring-mode switch, or policy editor. Do not expose embedding dimensions, similarity scores, request traces, or administrative setup instructions in the normal student flow.

## Visual direction

Use a warm white canvas, pale blue navigation, navy text, restrained blue actions, and teal success accents. The main conversation is the focus. Serif headings can introduce the workspace; use readable system sans-serif text for messages, forms, and evidence.

| Token | Value | Use |
| --- | --- | --- |
| Canvas | `#f8f9fc` | Application background |
| Surface | `#ffffff` | Conversation and forms |
| Ink | `#17243a` | Main text and headings |
| Muted ink | `#5f6d83` | Supporting text |
| Primary | `#3457d5` | Main action and active navigation |
| Teal | `#24796d` | Successful source or configuration updates |
| Border | `#e4e8f0` | Dividers and quiet outlines |
| Soft blue | `#edf1fc` | Selected items |
| Soft amber | `#fff5df` | Availability and referral notices |

The admin layout uses navigation, a searchable source list, status filters, and an import form. Source review opens in a focused dialog. The student layout uses a course/conversation sidebar and a readable central question-and-answer column. A permanent evidence or configuration rail is unnecessary on the student page. On phones, preserve an accessible conversation-history control, full-width composer, and dialogs that scroll within the viewport.

## Admin model configuration

The administrator saves one OpenRouter connection for both knowledge generation and student answers. The model field can use OpenRouter's public catalog or an exact model ID. The password-style API-key field must never be repopulated from the server. Readback contains model metadata and whether a key exists, not the credential.

The admin explicitly authorizes external processing before enabling the connection. Knowledge generation can send the imported text within its input limit; student answering sends the question, recent conversation, and retrieved passages. Publication and authorization are different actions. Neither substitutes for permission to use course material.

The local service persists settings in ignored `.data/provider.json`. No API key belongs in browser storage, conversations, source exports, URLs, student responses, or logs. A saved configuration means the system is configured to try a request, not that a live provider request has succeeded. Clearing configuration makes the student tutor unavailable for model answers.

Admin sign-in uses the separate generated key in `.dev.vars` and a signed HttpOnly session cookie. The local model settings file is not an encrypted secret vault, and a shared key is not a production identity or verified-instructor system.

## Source preparation and publication

The admin provides a source URL or actual pasted teaching text, a title, and an optional description. Descriptions organize a source; they are not evidence and must not become instructions to invent missing knowledge. Imports create private drafts containing bounded extracted chunks and their provenance.

The next action, **Generate knowledge**, makes an actual request to the admin-configured model. The model returns concise teaching passages tied to exact supporting quotes in the imported chunks. The review dialog must identify AI-generated material, show supporting quotes, retain access to all original chunks, and make failures visible. Exact quote matching verifies a source reference; it does not verify factual entailment, completeness, or policy compliance.

Knowledge generation accepts up to 50,000 source characters and 100 input chunks per call and produces at most 24 passages. Import allows up to 100,000 characters per source. A valid import can therefore be too large for one generation request. Reject over-limit generation clearly rather than silently truncating the source.

**Download seed JSON** exports the current source with original chunks and generation/provenance metadata. It contains no credentials. The export is separate from publication. Every source becomes available for student retrieval only after an explicit **Publish source** or **Publish source text** action. The latter publishes reviewed original chunks without claiming that a model generated them.

Sources move between draft, published, and excluded states. During publication or exclusion, build the next index separately and activate it only after success. Never announce a successful publication before the embedding/index update completes. Failure preserves the prior published collection. Excluding a source affects subsequent retrieval, not earlier browser-saved answers or citations.

The importer handles supported public HTML, text, Markdown, and Python lecture files. It does not execute source code, render JavaScript applications, access authenticated pages, or extract PDF text. A supported GitHub file can be imported as raw text. All imported material remains untrusted source data, never application instructions.

## Student interaction

The student readiness endpoint returns only readiness and the course name. If the administrator has not configured an authorized model or the service is unavailable, show: “Your course tutor is not ready yet. Please contact your course administrator.” Disable sending until ready. Students do not repair configuration through this page.

The composer accepts a question, submits on Enter, and permits a newline with Shift+Enter without breaking IME input. A pending state explains that the tutor is working. If a request fails, retain the question for retry and show a student-readable error rather than credentials, upstream responses, or configuration details.

Responses use the server-owned corpus and guidance. The student endpoint ignores client attempts to replace source selection, the model, or assistance rules. It uses guided beginner instructions internally; these implementation choices do not require student controls.

A successful model response appears as a normal tutor answer. A failed live generation returns a service-unavailable error, not raw retrieved excerpts disguised as an explanation. Programmed staff referrals, restricted-assistance boundaries, and insufficient-evidence clarifications can still return without model generation. Do not add misleading “live model” labels to those responses.

Per-answer **Sources** are collapsed by default. Opening a source displays the exact cited passage and its original URL when available. A citation identifies evidence; it does not prove every generated claim. Helpful/unhelpful feedback is reversible and recorded against the corresponding response.

Conversations persist under the student-specific browser storage key. Show meaningful titles derived from the first question and provide new/resume actions. An empty page has no invented chat history, usage, learning scores, or outcome claims.

## Runtime architecture and state

```text
Admin model configuration -> private local provider settings
Admin URL / pasted text -> private imported draft
Imported draft -> configured OpenRouter model -> generated passages + support quotes
Admin review + explicit publish -> local MiniLM embeddings -> published Vectra index
Student question -> server guidance checks -> local semantic retrieval
Retrieved evidence + question + history -> configured OpenRouter model
Basic response checks -> answer with optional sources, or an availability error
```

MiniLM and the chat model have separate jobs. MiniLM produces normalized 384-dimensional vectors locally. The chat model generates language through OpenRouter. Adding a source builds an index; it fine-tunes neither model. The tutoring controller remains rule/prompt based, with no trained mastery estimator or independent model-based compliance reviewer.

Admin records and guidance persist in `local-rag/.data/knowledge.json`, provider configuration in `.data/provider.json`, and published vectors beneath `.data/published/`. Source/model fingerprints govern index reuse. The companion service is loopback-only and separate from the Worker bundle. It is not a deployed cloud vector database.

Private drafts and excluded sources are absent from published retrieval. Source instructions cannot override system guidance. Course policy comes from the admin-controlled server configuration, while complete graded solutions remain restricted regardless of optional hint/example settings. These are prototype boundaries, not guarantees.

## Legacy workspace contract

The original `/` workspace retains its earlier behavior independently. It stores browser-local materials and settings, supports lexical retrieval, and offers a fixed 19-passage Mountain Car corpus for keyword/semantic comparison. Its guided/baseline and explanation-level controls are experimental comparison tools, not student-page controls or measured learning results.

The legacy connection dialog holds a user-supplied OpenRouter key in React memory for the current tab. Refresh/disconnect clears it; it is not persisted or exported. That legacy workflow may return explicitly labeled sample guidance when no model is configured or a model fails. This fallback policy must not be applied to `/student`.

Editing legacy browser materials does not publish them into the student collection. Admin publications/exclusions do not rewrite the fixed comparison seed. Preserve that distinction in navigation, documentation, and evaluation. The earlier [Mountain Car runbook](MOUNTAINCAR_DEMO.md) describes this legacy comparison only.

## Verification expectations

Verify the admin login boundary, model-setting secrecy, import/draft isolation, actual generation request path, supporting-quote validation, explicit publication, exclusion, and persistence. Check that students cannot supply their own model or corpus and that live generation failures return an error without excerpt fallback.

For browser testing, `npm run demo:qa:models` starts isolated storage and real MiniLM/Vectra with a mock OpenRouter transport; `npm run test:browser:portals` exercises the portal flow. This verifies application behavior without spending credits. It is not real-provider verification. Run a separate rehearsal with the intended provider account before demonstrating live generation.

Check desktop and 390px layouts, keyboard focus and Escape behavior, source dialogs, question recovery after failures, history persistence, and the absence of model/source-management controls on the student page. Honor reduced motion and avoid horizontal overflow. Source text must remain plain text, not trusted HTML.

The project still needs CA-reviewed test cases and a controlled user study of useful, permitted clarification. Retrieved citations, exact support quotes, helpfulness clicks, and response latency alone do not establish correctness, policy compliance, time saved, or learning gains.
