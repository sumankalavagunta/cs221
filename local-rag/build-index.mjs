import { openStore } from './store.mjs';
try {
  const { manifest } = await openStore({ onProgress: (message) => console.log(message) });
  console.log(JSON.stringify({ status: 'ready', ...manifest }, null, 2));
} catch (error) {
  console.error('Could not build the local index:', error instanceof Error ? error.message : 'Unknown failure');
  process.exitCode = 1;
}
