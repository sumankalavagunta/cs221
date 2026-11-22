# Local retrieval service

This local demo uses a pretrained `Xenova/all-MiniLM-L6-v2` embedding model with 384 dimensions and a persistent Vectra vector database. The model revision is pinned in `embeddings.mjs`. It does not train or fine-tune a model. Text is embedded on the local CPU; only the first model download needs Hugging Face connectivity.

From the project root:

```powershell
npm --prefix local-rag ci
npm --prefix local-rag run index
npm --prefix local-rag start
```

The service listens at `http://127.0.0.1:4318` only. The application server connects through `COURSEMENTOR_LOCAL_RAG_URL`. The browser uses the application's API rather than calling this port directly. Local embeddings do not need an API key. Optional knowledge generation and student explanations use the administrator's OpenRouter connection, stored only by this service.

Administrator operations additionally require a `COURSEMENTOR_ADMIN_TOKEN` of at least 24 characters. The application server authenticates its admin session, then supplies this shared local-service key as a bearer token. It is never sent to the model or returned by these endpoints. The root demo launcher configures the service's environment. A service started before this update must be restarted to expose the new endpoints.

`index` reads `../data/mountaincar.seed.json`, embeds each curated passage, and stores vectors plus source metadata in `.data/<corpus-model-fingerprint>/index.json`. `.data/manifest.json` identifies the current index. Model assets are cached in `.cache/`. Both directories are local ignored artifacts. Unchanged data reuses the existing index; changed corpus or model revisions create a different index directory. Stop and restart the service after editing the seed.

## API

- `GET /health`: readiness, model, revision, dimensions, corpus ID, passage count, and relative index path.
- `GET /corpus`: curated seed passages and provenance. These are paraphrases, not official instructor-approved material.
- `POST /search` with `{"query":"Why move away from the flag first?","topK":3}`: cosine-ranked passages with source metadata. Requests are limited to 4,000 query characters and five results. Similarity is a ranking score, not confidence or factual correctness.

The original endpoints above retain the fixed Mountain Car seed for reproducible comparisons. The student page uses a separate persistent published collection:

- `GET /published/corpus`: published chunks and provenance only; drafts and excluded sources are absent.
- `GET /published/policy`: the server-owned assistance settings in a `policy` field.
- `POST /search` with `collection: "published"`: real vector search over the active published index, with corpus ID `coursementor-published-v1`.
- `GET /admin/sources`: authenticated draft/published/excluded source records, chunks, policy, and indexing state.
- `POST /admin/preview`: authenticated `{title?, url?, text?, description?}` creates a private draft and reviewable chunks. Description is metadata, never generated evidence.
- `POST /admin/sources`: authenticated `{id, action: "publish" | "exclude" | "delete"}` updates a source. Deletion permanently removes its source text, generated passages, original evidence, and metadata from the admin collection and removes its passages from published retrieval. Published deletions build the replacement index before committing; a failed build preserves the previous source and index. The response is `{deletedId, chunkCount}` (plus `warning` if historical cache cleanup needs retry).
- `POST /admin/policy`: authenticated updates for course name, staff contact, examples, hints, and conceptual code guidance. Citation and official-rule referral requirements remain mandatory.
- `GET /admin/model`: authenticated `{model: {configured, model, hasKey, allowExternal}}`; never returns the saved API key.
- `POST /admin/model`: authenticated `{model, apiKey?, allowExternal}` saves the course connection. A blank or omitted key retains the saved key. `{action: "clear"}` removes the connection. Saving settings does not call a model; readiness means settings are present, not that provider access has been verified.
- `GET /published/model-status`: returns only `{configured: boolean}` for the student page.
- `POST /admin/generate`: authenticated `{id}` generates reviewable knowledge passages from a **draft's actual imported text** using the configured model. It preserves `originalChunks`, attaches exact supporting source quotes and generation metadata, and leaves the source as a draft. Published and excluded sources cannot be regenerated.
- `POST /internal/complete`: authenticated server-to-server `{messages: [{role, content}]}` uses the configured course model and returns `{content}`. Model IDs, API keys, and endpoint overrides are rejected in this request. This endpoint is not exposed by the application's browser-facing proxy.

Sources and assistance settings are persisted in `.data/knowledge.json`; published vectors live beneath `.data/published/`. New student collections start empty: import one lecture, generate passages with the configured model, review, then publish. Included demonstration summaries are no longer added automatically. Existing collections remain intact until an administrator changes or deletes their sources. `COURSEMENTOR_RAG_DATA_DIR` overrides the storage root for isolated tests. Draft and excluded sources stay in admin storage but cannot appear in new student retrievals. The fixed evaluation seed file is separate from the student collection. Failed index builds leave the previous published collection active.

Admin source rows and previews offer **Delete source**, followed by confirmation. Deletion also removes historical published vector-cache directories containing that source, while keeping the replacement index and unrelated files. Cache cleanup failures are reported; pending source IDs are persisted and retried when the service restarts. Deleting the final source leaves an empty collection, including after restart. Previously saved chat messages and downloaded JSON exports are separate copies and remain unchanged. Deletion does not call an external model.

The admin page's model settings are persisted separately in ignored `.data/provider.json`, using an atomic write with owner-only file permissions where supported. The raw key is never returned by admin or public reads, copied into source records, or included in service error responses. This is local filesystem storage, not encrypted secret management or production user authentication. External processing must be enabled before any completion request; imported source text and retrieved student context then go to OpenRouter and its selected provider.

The workflow is: import source text, generate a private draft if desired, review its supporting quotes, publish, then ask questions on `/student`. The same administrator-selected model generates the draft and student explanations. Publishing embeds the reviewed passages locally with MiniLM and replaces the active Vectra index. Students need no provider key or model selection. Publishing the original extracted text remains available without generation.

Knowledge generation uses one bounded model call, accepting at most 50,000 source characters and 100 original passages. It requests 1–24 teaching passages of 40–900 characters each and validates JSON locally, since not every OpenRouter model supports structured output. Every generated passage must cite an existing original chunk and an exact 15–200 character quote. These checks establish provenance, **not semantic correctness or guaranteed assignment compliance**; human review remains necessary. The original text is retained across regeneration, and failed generation leaves both the draft and published collection unchanged. There is no fine-tuning or model training.

Provider requests use a fixed HTTPS endpoint, a 20-second tutoring or 30-second generation deadline, a 300 KB response limit, and at most two simultaneous provider calls. Truncated, malformed, or secret-echoing responses fail with sanitized errors. Source input exceeding the generation limit is rejected before a model call, without silent truncation. Retained originals and generated content both count toward the workspace text limit.

URL imports accept public HTTP(S) HTML, text, Markdown, and Python lecture text. CS221 interactive viewer links such as `https://stanford-cs221.github.io/lectures/?trace=search` automatically import the corresponding Python lecture from the official `stanford-cs221/lectures` repository's `main` branch. The original viewer URL remains the citation link; `fetchedUrl` in the source record identifies the downloaded file. This imports authored text and code examples, not rendered diagrams or execution results. GitHub `blob` links to supported text files are also converted to raw file URLs; source programs are never executed. DNS addresses are checked and pinned to the connection, and each redirect is checked again. Local/private addresses, embedded credentials, unsupported content types, and oversized bodies are rejected. The network body limit is 1 MB, total import deadline is 15 seconds, source text limit is 100,000 characters, workspace limit is 500,000 characters, and there are at most 40 added sources. Large sources are rejected explicitly rather than silently truncated. Other interactive pages without readable content still require a source file link or pasted material. Restart the local service after importer changes.

Retrieval omits passages with cosine similarity below 0.30. This is a provisional threshold, not a calibrated safeguard. Course rules and assignment boundaries belong to the tutor application; vector retrieval cannot establish whether assistance is permitted.

## Checks and evaluation

```powershell
npm --prefix local-rag test
npm --prefix local-rag run evaluate
npm --prefix local-rag run test:publishing
```

The evaluation compares the existing keyword retriever against semantic retrieval on the same source passages and saves per-query observations to `evaluation-results.json`. The small author-created development set is not held out, not a user study, and not evidence of student learning or reliable compliance. Restricted-assistance cases in the dataset must be tested through the app's tutor API; they are excluded from retrieval metrics.

If setup fails, run `npm --prefix local-rag run index` for an actionable error. Check network access for the initial model download, then restart the service. It never substitutes fake vectors or silently reports failed retrieval as semantic retrieval.

The opt-in publishing check uses the real embedding model and vector database in an isolated temporary directory. It checks draft isolation, semantic retrieval immediately after publication, removal after exclusion, and exclusion after reopening persistent state. It does not modify the user's knowledge collection.

The service tests use an injected provider fixture to check model settings, secret isolation, external-processing consent, deadlines, provenance validation, private generation, publication persistence, and protected HTTP routes. They do not use a live OpenRouter account or establish the quality of a particular model's summaries.

Implementation references: [Transformers.js](https://huggingface.co/docs/transformers.js/en/pipelines), [model card](https://huggingface.co/Xenova/all-MiniLM-L6-v2), and [Vectra](https://github.com/Stevenic/vectra).
