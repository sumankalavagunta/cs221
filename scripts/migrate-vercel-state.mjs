import { put } from '@vercel/blob';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalSnapshot } from '../local-rag/hosted-backend.mjs';

// Run with Node's --env-file pointing to an ignored production env export.
// This copies the private local settings as well as knowledge into PRIVATE Blob.
// Existing hosted state is never overwritten by this one-time import.
if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('Provide the private Blob token through a local environment file.');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const snapshot = await createLocalSnapshot(path.join(root, 'local-rag', '.data'));
await put(process.env.COURSEMENTOR_BLOB_PATH || 'coursementor/state.json', JSON.stringify(snapshot), {
  access: 'private', addRandomSuffix: false, allowOverwrite: false,
  contentType: 'application/json', token: process.env.BLOB_READ_WRITE_TOKEN,
});
const state = JSON.parse(snapshot.files['knowledge.json']);
console.log(`Imported ${state.sources.length} sources into private hosted storage. Provider credentials were not printed.`);
