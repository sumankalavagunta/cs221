# Admin-managed model and student demo

Operating documentation for the November 17, 2026 local prototype. This is not course-report prose or evidence of completed user evaluation.

## Start and sign in

Stop any older demo with Ctrl+C in its own terminal, then run:

```powershell
cd D:\projects\cs221\coursementor-ai
npm run demo:setup
npm run demo
```

The app uses port 5173 and its local retrieval service uses port 4318. Keep the terminal open. Ctrl+C stops both services.

- Admin: `http://127.0.0.1:5173/admin`
- Student: `http://127.0.0.1:5173/student`
- Legacy comparison workspace: `http://127.0.0.1:5173/`

The launcher creates an admin access key in the ignored `.dev.vars` file if one is absent. Open the file locally and copy the value of `COURSEMENTOR_ADMIN_TOKEN` into the admin sign-in form. It is not the OpenRouter API key, and it is not sent to the model. The student page requires no admin sign-in.

## Configure the course model once

On `/admin`, open **Model settings**. Enter an OpenRouter model ID available to your account and its API key, authorize external processing when you have the necessary permission, and save the settings. The same configured model is used for source-knowledge generation and student answers.

Settings persist in ignored `local-rag/.data/provider.json`. The key is held on the local server, never returned in settings responses, placed in browser storage, sent to students, or included in a seed download. The form can indicate that a key is saved without showing it. Clearing the model disconnects the course model. A saved configuration is not proof that the provider will accept a request; make a real generation request before presenting.

Students do not choose models, enter keys, manage sources, or configure tutoring settings. They see their course name, a question box, answers, conversations, and feedback. Source citations remain available under collapsed **Sources** controls.

## Demonstrate the complete loop

1. **Prepare a private draft.** In **Knowledge base**, select **Source link** or **Paste content**. Enter a title and actual teaching material, then choose **Prepare preview**. The optional description organizes the source; it is not evidence and is not a request to invent content.
2. **Generate knowledge.** In the preview, choose **Generate knowledge**. This makes an actual OpenRouter call using the imported material and the course model. Wait for the returned passages; do not describe extraction alone as AI generation.
3. **Inspect provenance.** Review each generated passage against its supporting quotes. Expand the original imported passages if needed. A quote must match the named source chunk exactly, but that does not establish that the entire generated explanation is correct.
4. **Export if useful.** **Download seed JSON** downloads the current source passages, provenance, original chunks, and generation metadata. The exported file contains no provider key. Downloading does not publish the draft.
5. **Publish explicitly.** Choose **Publish source** after review. The local embedding model creates vectors, and the service replaces the published index only after the update succeeds. Nothing is published merely by importing or generating it.
6. **Ask as a student.** Open `/student` and ask a conceptual question about the new material. The backend searches the current published index and uses the admin model to generate the explanation. No setup is required in the student page.
7. **Exclude and retry.** Exclude the source in the admin page, start a fresh student conversation, and ask again. The excluded source is not eligible for new retrieval. Earlier saved answers and citations remain in that browser's history.

The source preview also offers **Publish source text** when a draft has not been AI-summarized. This publishes reviewed original chunks directly. It is a supported alternative to knowledge generation, not a claim that a model generated those passages.

## Material for a short demonstration

An original, non-assignment explanation is convenient for demonstrating a new source without a long import. For example, paste a short explanation of state and action values, add a title, generate passages, and ask why a high immediate reward does not necessarily imply a high long-term value. Review the generated wording before publishing it.

For a real source import, the public Mountain Car assignment page is available at:

```text
https://stanford-cs221.github.io/autumn2026/assignments/hw4_mountaincar/index.html
```

Its extracted material includes assignment instructions. Keep the demonstration conceptual and check the import size before generation. The full page may exceed the generation limit even when import succeeds; use a smaller source or reviewed pasted section rather than assuming the model saw the entire page.

The starter corpus distinguishes the course wrapper's reward description from default Gymnasium MountainCar-v0 rewards. That distinction remains a useful grounding case. A summary must not invent the course wrapper's exact reward formula.

## What each stage does

| Stage | Behavior |
| --- | --- |
| Source preview | Download or accept actual text, extract bounded chunks, retain the source location, and store a private draft. |
| Knowledge generation | Use the admin OpenRouter model to prepare source-backed passages and supporting quotes. |
| Review and export | Let the admin inspect generated passages beside original evidence and download seed JSON. |
| Publication | Embed reviewed passages locally with MiniLM and persist the new Vectra index. |
| Student question | Apply server-owned guidance, embed the question, and retrieve current published evidence. |
| Answer | Use the same admin model to explain the evidence, then perform basic response checks. |
| Display | Show a useful answer and optional sources, without exposing model or knowledge-management controls. |

MiniLM produces 384-dimensional vectors on the local CPU. The OpenRouter model handles language generation. Both are pretrained; neither is fine-tuned by this workflow. The teaching controller uses rules and prompts, not a trained student-mastery model or an independent compliance-review model.

## Readiness and failures

Without an authorized admin model configuration, `/student` says the course tutor is not ready and disables sending. Students are directed to their administrator rather than asked to enter a key.

A provider failure or rejected model answer returns a temporary-unavailability error and keeps the question available to retry. The student page does not silently replace that failure with retrieved source excerpts. Programmed responses can still handle requests for restricted assignment solutions, staff-only questions, and missing evidence without a model completion.

Knowledge-generation failures preserve the previous draft and published collection. They do not create synthetic successful results or publish partial output. The admin can retry, reduce the input, or review and publish the original source text instead.

## Limits and persistence

The importer supports public HTML, plain text, Markdown, and supported GitHub Python-file links. It does not execute code, render JavaScript applications, access protected pages, or extract PDF text. Use the raw lecture file or actual pasted teaching text when an interactive page contains little readable HTML.

- Import: up to 100,000 text characters per source, 40 added sources, and 500,000 characters across the collection.
- Knowledge generation: up to 50,000 source characters and 100 input chunks in one call; 1–24 generated passages.
- Supporting evidence: quotes must be exact substrings of the named original chunk. This is a provenance check, not factual entailment or policy certification.
- Publication: every publication requires an explicit admin action. Generation alone leaves a private draft.

| Location | Stored information |
| --- | --- |
| `local-rag/.data/provider.json` | Model ID, API key, and external-processing setting. |
| `local-rag/.data/knowledge.json` | Sources, original/generated passages, drafts, publication state, and guidance. |
| `local-rag/.data/published/` | Published vector indexes. |
| `local-rag/.cache/` | Downloaded MiniLM model. |
| Browser storage | Student conversations and feedback. |
| `.dev.vars` | Local service configuration and shared admin sign-in key. |

The local provider file is not an encrypted secret vault. Publishing is not verified instructor approval, and public accessibility does not settle external-processing permission. This prototype has a shared local admin key, not a production instructor-account system. Its student URL has not thereby been published on the internet.

## Automated checks and real-model rehearsal

Run the isolated model-flow preview in one terminal:

```powershell
npm run demo:qa:models
```

Then run the portal check in another terminal at the project directory:

```powershell
npm run test:browser:portals
```

This uses app port 5174, service port 4319, an admin key in `.dev.vars.qa`, and isolated source data under ignored `outputs/`. Storage, publication, embeddings, and vector retrieval are real. OpenRouter transport is mocked, so no credits are spent and no actual provider completion is verified. The normal local collection on ports 5173/4318 remains separate. Stop the QA preview with Ctrl+C.

The publishing-only check also uses real MiniLM/Vectra in a temporary store:

```powershell
npm --prefix local-rag run test:publishing
```

Before the meeting, repeat source generation and one student question through `npm run demo` using your real admin-configured provider. Do not present mocked transport results as live-provider verification. Current checks and explicitly labeled historical results are listed in the project README.

## Legacy workspace

The original `/` workspace retains fixed-seed keyword/semantic comparisons, explanation-level and tutoring-mode controls, and its own session-only OpenRouter connection. It can display explicitly labeled sample guidance without a model. Those features are separate from the simplified `/student` flow and do not update the published collection. Use `/admin` for course knowledge and model management.
