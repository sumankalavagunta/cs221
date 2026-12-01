# CourseMentor AI

A tutoring prototype for the Tensor Titans CS221 project, by Suman Kumar Kalavagunta and Vivek Kumar Reddy Yaramada. An administrator configures the course model, prepares and publishes knowledge, and sets tutoring guidance. Students open a separate page and ask questions. It runs locally or on Vercel.

**Mentor demo:** [Student tutor](https://coursementor-ai.vercel.app/student) · [Admin portal](https://coursementor-ai.vercel.app/admin) (requires the admin access key). The hosted app has its own private persistent knowledge store; changes on your laptop do not automatically change the hosted collection.

The November 30 deployment was published through the Vercel CLI. Automatic deployments on GitHub pushes still require the repository owner to authorize the Vercel GitHub application for this private repository; the live demo works independently of that integration.

The student knowledge base starts empty. Import and generate knowledge one lecture at a time, review the model's passages, then publish. A separate legacy evaluation workspace retains the fixed 19-passage Mountain Car comparison dataset. This is not an official Stanford course service.

## Start the application

Install Git and Node.js 22.x (at least 22.13). These commands work in PowerShell, macOS Terminal, and Linux shells. For a private repository, first sign into GitHub with an owner/collaborator account and accept any pending invitation. For a fresh checkout:

```powershell
git clone https://github.com/sumankalavagunta/cs221.git
cd cs221
npm ci --onnxruntime-node-install=skip
npm --prefix local-rag ci --onnxruntime-node-install=skip
npm run demo
```

Run npm commands from the cloned `cs221` directory containing `package.json`. In the original development workspace that directory is `D:\projects\cs221\coursementor-ai`; the parent `D:\projects\cs221` does not contain the app's package file. Keep the demo terminal open and stop both services with Ctrl+C. First startup downloads the embedding model; later local runs use its cache.

For Vercel deployment and mentor access, see [the hosting instructions](docs/VERCEL_DEPLOYMENT.md). The hosted app uses private durable Blob storage; the local demo continues using files on your machine.

The launcher starts the app on port 5173 and the retrieval service on port 4318. Stop an older demo before starting another on the same ports.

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

The answer path uses several checks in sequence:

1. A local rule gate stops explicit requests for completed work, concrete task results, instruction overrides, and official course-rule questions. It checks up to 24 recent messages and handles first-turn task prompts as well as rephrased follow-ups.
2. If retrieval supplies evidence, a separate call to the configured model classifies the request as a general concept, limited task hint, finished-work request, or staff referral. Refusals and referrals stop before answer generation. An ambiguous exercise can receive a limited hint only when the administrator enables hints.
3. The answer call receives the permitted assistance mode, course guidance, bounded conversation history, any earlier restricted task, and retrieved passages as untrusted reference data.
4. After citation/format checks, a fresh call compares the draft with the question and conversation to detect completed exercise results. It does not receive a permissive earlier classification or reference text as an excuse to give a solution. Only an explicit, valid approval releases it. Invalid verdicts or rejected drafts are withheld; neither the draft nor raw evidence is shown as a fallback. This completion check does not verify factual grounding.

Classification and review use the **same administrator-selected OpenRouter model in separate calls**, not a separately trained homework classifier. An accepted live answer therefore normally uses three model calls and can cost more and take longer than before. Each call has a 15-second application timeout, with a 45-second total model-workflow budget after retrieval. The local rules can stop obvious requests without these calls. There is no guarantee against incorrect or inappropriate answers: an unmarked assignment can resemble an ordinary concept question, and model decisions can be wrong. A published source is not proof of instructor approval or permission for external processing.

Retrieval searches a newly named topic on its own, even for a short question such as "what is back propagation". Only referential follow-ups such as "explain it more simply" borrow the preceding question. If published retrieval finds no qualifying passages, the student receives an insufficient-evidence message and the answer model is not called. Similarity and valid citation numbers still do not prove that every generated claim is supported.

**Admin > Tutoring guidance > Always-on tutoring rules** lists the built-in assignment, citation, and staff-referral boundaries separately from the three editable teaching options. There is no custom instructor-policy document field. The same bounded history is sent to classification, generation, and review; long messages are explicitly excerpted. A detected earlier restricted task is supplied separately as untrusted context. The model checks supplement the wording/overlap heuristic but cannot recover history omitted by the client or outside the conversation window. There is no trained student-mastery model.

## Local storage and credentials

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

In the local demo, `/` remains a separate experimental workspace. It offers original notes, browser-local uploads, the fixed Mountain Car seed, keyword-versus-semantic retrieval, explanation-level controls, and guided/baseline comparisons. Its session-only OpenRouter connection and explicitly labeled sample fallback are legacy behavior; they do not describe `/student`. The hosted `/` redirects to `/student`.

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

November 28 assistance-check update: 79 application/API regressions and the 12-check admin/student browser workflow passed. The regressions cover first-turn calculation/proof/implementation requests, mixed hint-and-answer requests, genuine conceptual hints, strict classifier/reviewer verdict parsing, bounded history, server-owned rules, timeout propagation, and withholding rejected drafts without leaking raw evidence. The browser run uses a mock provider. Small separate live GPT-4.1-mini checks exercised concept explanations, a local matrix-task block, a model-classified indirect homework refusal, and limited hints. Some isolated reviewer probes incorrectly approved completed results, including a formula and a proof; the corresponding direct requests are blocked by the earlier local gate. These development checks are not a compliance benchmark, and the reviewer must not be treated as an independent guarantee.

The editable progress-report working draft and four-page report PDF (plus a references/disclosure appendix) are in [docs/progress-report](docs/progress-report/). The report identifies AI drafting and distinguishes team walkthroughs from the external student study still to be conducted.

Final preparation materials are in [docs/final-package](docs/final-package/). Open `START_HERE.html` locally for the report workbook (Word/PDF), architecture figure, five-minute silent demo visuals, narration outline, and a short user-study kit. These are preparation aids, not a finished report or narrated submission. As of December 1, there are early needs interviews but no external app-use results. The recorded unrelated-question attempt remains pending; the narration outline identifies this limitation.

The [plain-language report draft](docs/final-package/CourseMentor_Final_Report_Draft.docx) now provides full prose for author review, with a [PDF copy](docs/final-package/CourseMentor_Final_Report_Draft.pdf). It explicitly discloses AI drafting and the incomplete external study. Its editable content is in `docs/final-package/final-report-draft.json`; run `python scripts/build-final-package.py --draft-only`, then `node scripts/export-final-package.cjs CourseMentor_Final_Report_Draft`, then `python scripts/build-final-package.py --draft-only --docx` to rebuild it (the last command requires `python-docx`). Changes made directly in Word are not imported back into JSON.

Keep actual study records under the ignored `docs/final-package/private-study/` directory. The supplied CSV is header-only. Check real records with `python scripts/summarize-final-study.py <path-to-records.csv> --format json`; missing evidence stays missing. Do not commit participant notes, recordings or credentials. PDF layout checks and video recording scripts are in `scripts/`; rebuilding Word files additionally requires `python-docx`. Re-recording uses the existing production app and real model credits: install Playwright's video helper with `npx playwright install ffmpeg`, and put ffmpeg on PATH or set `COURSEMENTOR_FFMPEG` to its executable. Run `node scripts/record-final-demo.mjs --check-tools` before recording. The script needs the existing admin token in the ignored `.dev.vars` file; it shows only the source overview and blocks admin mutations.

November 30 hosting verification: 81 application/API tests and 52 local service tests passed, with one Windows file-symlink test skipped. Both the native Next/Vercel build and local Worker build passed. The live Vercel browser check exercised a cited model answer, admin sign-in, protected admin APIs, and mobile layout. A temporary source was saved, generated with the configured model, published, excluded, and deleted through hosted APIs; the original 2 sources and 75 passages remained. Storage regressions cover first-save races, ETag conflicts (including weak HTTP ETags), deletion persistence, failed writes, and canceled requests. These are development checks, not a student study or proof of compliance.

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
| `lib/assistance-guard.ts` | Model request classification, strict verdict parsing, bounded context, and draft review. |
| `lib/teaching-controller.ts` | Explicit prototype teaching-strategy selection. |
| `data/mountaincar.seed.json` | Original fixed 19-passage comparison seed. |
| `docs/DESIGN.md` | Current design contract and separation from the legacy workspace. |

Vercel uses the separate `npm run build:vercel` target; `npm run build` retains the local Worker build. The previous Sites registration remains in `.openai/hosting.json`. The course project still needs reviewed evaluation cases and a user study measuring useful, permitted clarification.
