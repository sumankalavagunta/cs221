# CourseMentor AI

A local tutoring prototype for the Tensor Titans CS221 project, by Suman Kumar Kalavagunta and Vivek Kumar Reddy Yaramada. An administrator configures the course model, prepares and publishes knowledge, and sets tutoring guidance. Students open a separate page and ask questions.

The student knowledge base starts empty. Import and generate knowledge one lecture at a time, review the model's passages, then publish. A separate legacy evaluation workspace retains the fixed 19-passage Mountain Car comparison dataset. This is not an official Stanford course service.

## Start the application

Use Node.js 22.13 or newer. For a fresh checkout:

```powershell
git clone https://github.com/sumankalavagunta/cs221.git
cd cs221
npm install
npm run demo:setup
npm run demo
```

For the existing local workspace, run `npm run demo` from `D:\projects\cs221\coursementor-ai`. Stop an older demo with Ctrl+C in its terminal before restarting. `demo:setup` installs the local service dependencies. The launcher starts the app on port 5173 and the retrieval service on port 4318. Keep that terminal open; Ctrl+C stops both services.

| Page | Purpose |
| --- | --- |
| `http://127.0.0.1:5173/admin` | Configure the model, prepare source drafts, generate knowledge, review and publish passages, and set tutoring guidance. |
| `http://127.0.0.1:5173/student` | Ask questions, continue a conversation, and give feedback. No model or source setup is exposed here. |
| `http://127.0.0.1:5173/` | Legacy workspace for fixed-seed retrieval comparisons and browser-local experiments. |

The launcher generates a shared admin access key in the ignored `.dev.vars` file if one is missing. Open that file in your editor and copy the value of `COURSEMENTOR_ADMIN_TOKEN` into the admin sign-in form. The launcher does not print the key. It is separate from the OpenRouter API key.

## Admin-managed knowledge and answers

1. Sign in at `/admin`, open **Model settings**, and save an OpenRouter model ID, API key, and external-processing authorization. This one connection is used for knowledge generation and student answers.
2. Open **Knowledge base**. Supply a public source URL or paste actual teaching material, then choose **Prepare preview**. The description is organizational metadata; it is not evidence and does not generate missing course facts.
3. Choose **Generate knowledge** to make an actual OpenRouter request over the imported text. The model produces concise passages with supporting quotes tied to original source chunks.
4. Review the generated passages, quotes, and original imported text. **Download seed JSON** exports that source and its provenance. Generation and export do not publish anything.
5. Choose **Publish source**. MiniLM embeds the reviewed passages on the local CPU, and Vectra replaces the published index after the update succeeds. **Publish source text** is the alternative for directly publishing reviewed original chunks without AI summarization.
6. Open `/student` and ask a question. The backend retrieves published evidence and uses the admin-configured model to generate the answer. **Exclude source** keeps the source for later reuse while removing it from subsequent retrieval. **Delete source** permanently removes its stored passages and published vector caches after confirmation. Earlier saved conversations and downloaded exports remain separate copies.

The complete walkthrough is in [docs/ADMIN_STUDENT_DEMO.md](docs/ADMIN_STUDENT_DEMO.md).

The student page has no key field, model selector, source browser, or tutoring-settings editor. Answer citations remain available under a collapsed **Sources** control. If the course model is not configured, the tutor is shown as not ready. A failed live completion returns an availability error; it is not replaced with a raw-excerpt answer. Programmed assignment boundaries, staff referrals, and insufficient-evidence clarifications can still return without model generation.

## Models and limits

`Xenova/all-MiniLM-L6-v2` creates normalized 384-dimensional embeddings locally through Transformers.js. Vectra stores those vectors and metadata on disk. The first model download needs network access; embedding source text and questions happens on the local CPU. Neither this model nor the OpenRouter chat model is fine-tuned by adding material.

The importer accepts public HTML, plain text, Markdown, and supported GitHub Python lecture-file links. It does not render JavaScript applications, execute source code, import authenticated pages, or extract PDFs. Import limits are 100,000 text characters per source, 40 added sources, and 500,000 characters across the collection.

AI knowledge generation is a separate, bounded operation: at most 50,000 source characters and 100 input chunks per call, producing at most 24 generated passages. Oversized input is rejected rather than silently truncated. Supporting quotes must exactly match their named original chunks. This verifies provenance, not whether every generated claim follows from the quote. Admin review remains necessary before publication.

The rule-based teaching controller and explicit assistance instructions guide the answer model. There is no independent second-model compliance reviewer, trained student-mastery model, or guarantee against incorrect or inappropriate answers. A published source is not proof of instructor approval or permission for external processing.

Retrieval searches a newly named topic on its own, even for a short question such as "what is back propagation". Only referential follow-ups such as "explain it more simply" borrow the preceding question. If published retrieval finds no qualifying passages, the student receives an insufficient-evidence message and the answer model is not called. Similarity and valid citation numbers still do not prove that every generated claim is supported.

**Admin > Tutoring guidance > Always-on tutoring rules** lists the built-in assignment, citation, and staff-referral boundaries separately from the three editable teaching options. There is no custom instructor-policy document field. Student requests include up to 24 recent messages. A bounded wording/overlap check carries a previously restricted task into matching follow-ups; clear restatements are stopped before retrieval or model generation. Permitted intermediate questions include the earlier task as untrusted context with explicit instructions to withhold its finished result. This is a prototype heuristic, not a semantic compliance judge; it can miss paraphrases or context omitted from the conversation window.

## Storage and credentials

| Location | Contents |
| --- | --- |
| `.dev.vars` | Local service configuration and shared admin access key. |
| `local-rag/.data/provider.json` | Admin-managed model ID, OpenRouter API key, and authorization setting. |
| `local-rag/.data/knowledge.json` | Sources, private drafts, original/generated passages, status, and guidance. |
| `local-rag/.data/published/` | Published vector indexes. |
| `local-rag/.cache/` | Downloaded embedding model. |
| Browser storage | Conversations and response feedback; no admin or model keys. |

The model credential persists in an ignored local server file, not an encrypted secret vault. It is never returned by the settings API, exposed to students, or included in seed exports. Admin settings responses report only whether a key exists. Knowledge generation sends bounded imported text to OpenRouter; student generation sends the question, recent conversation, and selected evidence. The shared admin key is not sent to the model.

Drafts and excluded sources stay in admin storage but are omitted from the student collection. Publishing and exclusion update the running index without restarting. These are local files, not a cloud-synchronized database or production instructor-account system.

## Legacy comparison workspace

The `/` route remains a separate experimental workspace. It offers original notes, browser-local uploads, the fixed Mountain Car seed, keyword-versus-semantic retrieval, explanation-level controls, and guided/baseline comparisons. Its session-only OpenRouter connection and explicitly labeled sample fallback are legacy behavior; they do not describe `/student`.

The fixed seed is independent of later admin publications and exclusions. Uploads in that old workspace are not automatically embedded into the student collection. Use `/admin` for the shared course knowledge base. The earlier workflow is documented in [docs/MOUNTAINCAR_DEMO.md](docs/MOUNTAINCAR_DEMO.md).

## Checks

From the project directory:

```powershell
npm run check
npm test
npm run test:rag
npm --prefix local-rag run test:publishing
npm run rag:evaluate
npm run build
```

For the admin-model, knowledge-generation, and student browser flow, start an isolated QA preview:

```powershell
npm run demo:qa:models
```

Keep that terminal open. In another terminal in the same directory:

```powershell
npm run test:browser:portals
```

This preview uses app port 5174, service port 4319, `.dev.vars.qa`, and isolated data under ignored `outputs/`. It uses real local embeddings, storage, and application endpoints with a **mock OpenRouter transport**. It does not spend model credits or verify a real provider completion. Use `npm run demo` with a real admin-configured key for that separate check.

The legacy browser checks use the same isolated app with `QA_BASE_URL` set:

```powershell
$env:QA_BASE_URL = "http://127.0.0.1:5174"
npm run test:browser
npm run test:browser:rag
```

Browser checks use Playwright and locally installed Google Chrome. Reports and screenshots are written beneath ignored `outputs/`. Stop the QA preview with Ctrl+C when finished.

Latest development verification through November 21: TypeScript checking, the production build, and all 59 engine/API tests passed. The local service suite passed 45 tests with one file-symlink test skipped because of Windows privileges; directory-junction checks passed. The real MiniLM/Vectra publication integration check passed 14 checks. The admin/student browser flow passed 12 checks with real storage and embeddings and a deterministic mock provider. Separate manual browser checks exercised the assignment follow-up boundary, new-topic abstention, and desktop/mobile tutoring-rule display. A live `openai/gpt-4.1-mini` Tensor explanation with three citations was also checked manually; this was a development observation, not a user study or a latency benchmark.

The November 16 fixed-seed retrieval smoke set found expected evidence in 6/8 semantic queries and 3/8 keyword queries; both abstained on the one unrelated query. Semantic search missed two paraphrases. These are author-created development cases, not a held-out benchmark or evidence of learning gains. The automated browser checks do not use real-key OpenRouter completions.

The editable progress-report working draft and four-page report PDF (plus a references/disclosure appendix) are in [docs/progress-report](docs/progress-report/). The report identifies AI drafting and distinguishes team walkthroughs from the external student study still to be conducted.

## Project map

| Path | Purpose |
| --- | --- |
| `components/admin-workspace.tsx` | Admin model settings, source review, generation, publishing, and guidance. |
| `components/student-workspace.tsx` | Focused student Q&A, history, feedback, and optional sources. |
| `app/api/admin/` | Authenticated administration endpoints. |
| `app/api/student/` | Readiness and server-controlled tutoring endpoints. |
| `local-rag/model-store.mjs` | Private provider settings and bounded OpenRouter calls. |
| `local-rag/knowledge-generation.mjs` | Source-backed knowledge prompts and output/provenance validation. |
| `local-rag/knowledge-store.mjs` | Draft/published state, guidance, and atomic index replacement. |
| `local-rag/source-import.mjs` | Bounded public-source import and text extraction. |
| `lib/model-provider.ts` | Retrieval, tutoring generation, and response checks. |
| `lib/teaching-controller.ts` | Explicit prototype teaching-strategy selection. |
| `data/mountaincar.seed.json` | Original fixed 19-passage comparison seed. |
| `docs/DESIGN.md` | Current design contract and separation from the legacy workspace. |

This work is local-only. The previous Sites registration remains in `.openai/hosting.json`; no deployment URL has been verified. The course project still needs reviewed evaluation cases and a user study measuring useful, permitted clarification.
