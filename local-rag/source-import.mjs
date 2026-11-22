import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { parse } from 'parse5';

export const MAX_SOURCE_CHARACTERS = 100_000;
const MAX_DOWNLOAD_BYTES = 1_000_000;
const OMIT = new Set(['script', 'style', 'nav', 'header', 'footer', 'noscript', 'template', 'svg', 'canvas', 'form', 'button', 'input', 'select', 'textarea']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'pre', 'blockquote', 'tr', 'br']);

export function sourceError(message, status = 400) { const error = new Error(message); error.status = status; return error; }

export function isPublicAddress(address) {
  try { return ipaddr.process(address).range() === 'unicast'; }
  catch { return false; }
}

export function sourceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw sourceError('Enter a complete public HTTP or HTTPS source link.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || value.length > 2_000
      || (url.port && url.port !== '80' && url.port !== '443')) {
    throw sourceError('Use a public HTTP or HTTPS URL on a standard port, without embedded credentials.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || !host.includes('.') && !isIP(host)
      || (isIP(host) && !isPublicAddress(host))) {
    throw sourceError('Private, loopback, and local-network source URLs are not allowed.');
  }
  url.hash = '';
  return url;
}

/** Pin the vetted address into the actual HTTP connection; do not resolve twice. */
export async function resolvePublicTarget(value, resolver = lookup) {
  const url = sourceUrl(String(value));
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolver(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw sourceError('The source hostname resolves to a private or unsupported network address.');
  }
  return { url, address: addresses.find(({ family }) => family === 4) ?? addresses[0] };
}

export function githubRawUrl(url) {
  if (url.hostname !== 'github.com') return url;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 5 || parts[2] !== 'blob' || !/\.(?:py|txt|md|markdown)$/i.test(parts.at(-1))) return url;
  return new URL(`https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${parts.slice(3).join('/')}`);
}

/** The CS221 viewer loads executable lectures; import their authored text without running it. */
function cs221LectureSource(url) {
  if (url.hostname !== 'stanford-cs221.github.io' || !['/lectures', '/lectures/', '/lectures/index.html'].includes(url.pathname)) return null;
  const traces = url.searchParams.getAll('trace');
  if (traces.length !== 1 || !/^[a-z][a-z0-9_]{0,79}$/.test(traces[0])) {
    throw sourceError('Use a CS221 lecture link with one valid trace name, such as https://stanford-cs221.github.io/lectures/?trace=search.');
  }
  return {
    url: new URL(`https://raw.githubusercontent.com/stanford-cs221/lectures/main/${traces[0]}.py`),
    title: `CS221 lecture: ${traces[0].replaceAll('_', ' ')}`,
  };
}

function download(target, timeoutMs) {
  return new Promise((resolve, reject) => {
    const transport = target.url.protocol === 'https:' ? https : http;
    const request = transport.request(target.url, {
      method: 'GET', agent: false,
      headers: { Accept: 'text/html, text/plain, text/markdown, application/xhtml+xml', 'Accept-Encoding': 'identity', 'User-Agent': 'CourseMentor-local-source-preview/1.0' },
      lookup: (_host, options, callback) => options?.all
        ? callback(null, [target.address]) : callback(null, target.address.address, target.address.family),
    }, (response) => {
      const status = response.statusCode ?? 500;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        resolve({ status, location: response.headers.location }); return;
      }
      if (status < 200 || status >= 300) { response.destroy(); reject(sourceError(`The source returned HTTP ${status}. Use an accessible page or paste its text.`, 422)); return; }
      const type = String(response.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (!['text/html', 'text/plain', 'text/markdown', 'text/x-python', 'application/xhtml+xml'].includes(type)) {
        response.destroy(); reject(sourceError('This importer supports HTML, plain text, Markdown, and Python lecture text. Paste extracted text for PDF or other files.', 415)); return;
      }
      if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
        response.destroy(); reject(sourceError('The source requires compressed transfer. Paste the relevant source text instead.', 422)); return;
      }
      if (Number(response.headers['content-length'] ?? 0) > MAX_DOWNLOAD_BYTES) {
        response.destroy(); reject(sourceError('The source page is too large. Paste a focused section instead.', 413)); return;
      }
      const chunks = []; let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_DOWNLOAD_BYTES) { response.destroy(); reject(sourceError('The source page is too large. Paste a focused section instead.', 413)); }
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status, type, text: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    const timer = setTimeout(() => request.destroy(sourceError('Source download timed out. Try again or paste the text.', 408)), timeoutMs);
    request.once('close', () => clearTimeout(timer));
    request.once('error', reject);
    request.end();
  });
}

function walkText(node) {
  if (node.nodeName === '#text') return node.value ?? '';
  if (OMIT.has(node.tagName)) return '';
  const attrs = new Map((node.attrs ?? []).map(({ name, value }) => [name, value]));
  if (attrs.has('hidden') || attrs.get('aria-hidden') === 'true' || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.get('style') ?? '')) return '';
  const text = (node.childNodes ?? []).map(walkText).join('');
  return BLOCK.has(node.tagName) ? `\n\n${text}\n\n` : text;
}

function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.childNodes ?? []) { const result = find(child, predicate); if (result) return result; }
}

export function cleanText(text) {
  return text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[\t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function extractHtml(html) {
  const document = parse(html);
  const titleNode = find(document, (node) => node.tagName === 'title');
  const content = find(document, (node) => node.tagName === 'main' || node.tagName === 'article')
    ?? find(document, (node) => node.tagName === 'body') ?? document;
  return { title: cleanText(titleNode ? walkText(titleNode) : '').slice(0, 200), text: cleanText(walkText(content)) };
}

async function beforeDeadline(operation, deadline) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(sourceError('Source download timed out. Try again or paste the text.', 408)), Math.max(1, deadline - Date.now()));
      }),
    ]);
  } finally { clearTimeout(timer); }
}

export async function fetchSource(value, { resolver = lookup, downloader = download, timeoutMs = 15_000 } = {}) {
  const original = sourceUrl(value);
  let current = original;
  let lectureTitle = '';
  const deadline = Date.now() + Math.max(1, Math.min(timeoutMs, 15_000));
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (Date.now() >= deadline) throw sourceError('Source download timed out.', 408);
    const lecture = cs221LectureSource(current);
    if (lecture) { current = lecture.url; lectureTitle = lecture.title; }
    current = githubRawUrl(current);
    const target = await beforeDeadline(resolvePublicTarget(current, resolver), deadline);
    const result = await beforeDeadline(downloader(target, Math.max(1, deadline - Date.now())), deadline);
    if ([301, 302, 303, 307, 308].includes(result.status)) {
      if (!result.location || redirects === 3) throw sourceError('The source redirected too many times or omitted its destination.', 422);
      current = sourceUrl(new URL(result.location, current).href);
      continue;
    }
    const extracted = result.type.includes('html') ? extractHtml(result.text) : { title: '', text: cleanText(result.text) };
    if (extracted.text.length > MAX_SOURCE_CHARACTERS) throw sourceError('The extracted source exceeds 100,000 characters. Paste the relevant section instead.', 413);
    if (extracted.text.length < 40) throw sourceError('This page has too little readable text. For an interactive lecture, use its GitHub Python file or paste the actual material.', 422);
    return { ...extracted, title: extracted.title || lectureTitle, url: original.href, fetchedUrl: current.href };
  }
  throw sourceError('The source could not be imported.', 422);
}

export function chunkText(text, maximum = 900) {
  const pieces = []; let remaining = cleanText(text);
  while (remaining.length > maximum) {
    const paragraph = remaining.lastIndexOf('\n\n', maximum);
    const sentence = remaining.lastIndexOf('. ', maximum);
    const space = remaining.lastIndexOf(' ', maximum);
    const boundary = paragraph >= maximum / 3 ? paragraph : sentence >= maximum / 3 ? sentence + 1 : space >= maximum / 3 ? space : maximum;
    pieces.push(remaining.slice(0, boundary).trim());
    remaining = remaining.slice(boundary).trim();
  }
  if (remaining) pieces.push(remaining);
  return pieces;
}
