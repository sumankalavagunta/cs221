# Deploy CourseMentor to Vercel

The hosted app runs native Next.js on Node.js. A **private Vercel Blob store** persists course knowledge, the published Vectra index, guidance, and provider settings together. Temporary function files are working copies, not the authoritative database. `npm run demo` retains the existing local workflow.

## Accounts and setup

The GitHub repository can stay private. Invite collaborators and accept their invitations to grant clone/push access. Public visibility does not grant write access. Codex and GitHub account emails do not need to match.

For automatic Git deployments, the repository owner must authorize the Vercel GitHub application for `sumankalavagunta/cs221`. This is separate from accepting a collaborator invitation. CLI deployments work without Git integration.

1. Import the repository into Vercel as **Next.js**, with root directory `.` and Node.js **22.x**. The repository contains the app directly; do not enter a nested `coursementor-ai` root after cloning. `vercel.json` specifies installation, build output, and the 120-second API duration.
2. Create a **private** Blob store and connect it to production. This supplies `BLOB_READ_WRITE_TOKEN`. Never use public Blob storage for this app.
3. Set `COURSEMENTOR_ADMIN_TOKEN` to a random secret of 24–512 characters without whitespace. Store it privately; it is the admin sign-in key. Do not commit it or prefix it with `NEXT_PUBLIC_`.
4. `vercel.json` sets `COURSEMENTOR_BACKEND=vercel-blob` and `COURSEMENTOR_NATIVE_NEXT=1`. The optional `COURSEMENTOR_BLOB_PATH` defaults to `coursementor/state.json`.
5. Deploy, open `/admin`, sign in, and configure an OpenRouter model/key. Authorize external processing only for material you may send. Import a source, generate/review passages, and publish. Fresh installations start empty.
6. Test `/student` with a question supported by published material, then share that URL. Hosted `/` redirects to `/student`. Keep the admin key private.

Use a separate Blob store or distinct snapshot path for preview/development. A preview must not modify production knowledge accidentally. Do not point hosted functions to `127.0.0.1`.

## CLI deployment

Run from the cloned repository:

```sh
npx vercel login
npx vercel link
npx vercel blob create-store coursementor-knowledge --access private --yes --environment production
npx vercel env add COURSEMENTOR_ADMIN_TOKEN --environment production --sensitive
npx vercel --prod
```

Create the store once; retain an existing private store connection on redeployments. Signing into the Vercel website does not sign in the CLI.

## Persistence and models

Every hosted operation reads the latest private snapshot. Updates use a conditional write against its ETag. Conflicting changes require reloading; published passages and their vectors commit together. Deleted/excluded sources are removed from subsequent retrieval. After a network timeout, reload to see whether a save committed before retrying.

The snapshot includes drafts and the OpenRouter key. The server alone reads it using the private Blob credential. Admin APIs return only key-presence metadata. This is private storage, not a separate encrypted credentials vault. Never share Blob tokens, admin keys, or `.env`/`.dev.vars` files.

MiniLM embeddings run on the server CPU; no training/fine-tuning occurs. Vectors persist in Blob. The quantized model downloads to a temporary cache on cold instances, so the first search or publication may take longer. Tutor classification, generation, and review use the admin-selected OpenRouter model and consume credits.

The build explicitly includes the Linux CPU runtime and pins Vectra's UUID dependency to a patched CommonJS-compatible release. Keep the lockfiles and tracing configuration when upgrading these packages; a successful frontend build alone does not verify native inference.

To migrate an existing local installation once, export production environment variables to an ignored file with `npx vercel env pull .env.vercel.production --environment production`, then run `node --env-file=.env.vercel.production scripts/migrate-vercel-state.mjs`. This copies local knowledge, vectors, and private model settings to the private store and refuses to overwrite existing hosted state. Keep the environment file private. Subsequent admin edits in the hosted and local installations are independent.

This mentor demo uses a shared admin key. It does not add separate instructor accounts or distributed rate limiting. Assignment checks remain fallible as explained in the README.

## Verification and troubleshooting

```sh
npm ci --onnxruntime-node-install=skip
npm --prefix local-rag ci --onnxruntime-node-install=skip
npm run check
npm test
npm run test:rag
npm run build:vercel
```

`npm run start:vercel` starts the native build on port 3000. To test the hosted backend locally, configure ignored `.env.local` with the backend flag, admin key, and a **separate test** Blob store/path. Otherwise use `npm run demo`.

- **Tutor not ready:** configure the model and authorized external processing in `/admin`.
- **No supporting material:** publish a relevant source; drafts are not searched.
- **Hosted service unavailable:** check Vercel function logs, private storage connection, and environment variables.
- **Concurrent update:** reload the admin page before repeating the change.
- **Private Git repository unavailable:** authorize Vercel from the repository owner's GitHub account. Public visibility is unnecessary.
- **Clone fails:** accept the collaborator invitation and authenticate Git with an account that has access.

References: [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github), [private Blob storage](https://vercel.com/docs/vercel-blob/private-storage), [Blob SDK conditional writes](https://vercel.com/docs/vercel-blob/using-blob-sdk).
