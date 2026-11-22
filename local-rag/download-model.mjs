import { embed, MODEL, DIMENSIONS } from './embeddings.mjs';
await embed('A car gathers momentum to climb a hill.');
console.log(JSON.stringify({ status: 'ready', model: MODEL, dimensions: DIMENSIONS }));
