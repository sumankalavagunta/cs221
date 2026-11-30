// The Worker local preview uses the companion HTTP service, not native Node RAG.
export async function dispatchHostedService() {
  throw Object.assign(new Error('Hosted storage requires the native Next build.'), { status: 503 });
}
