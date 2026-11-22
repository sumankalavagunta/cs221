import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sourceUrl, resolvePublicTarget, fetchSource, extractHtml, chunkText, isPublicAddress } from '../source-import.mjs';
import { authorizedAdmin } from '../admin-auth.mjs';
import { openKnowledgeStore, DEFAULT_POLICY } from '../knowledge-store.mjs';
import { createRagServer } from '../server.mjs';

const seed = { schemaVersion: 1, corpusId: 'seed', title: 'Seed', sources: [{ id: 'seed-one', title: 'Seed one', url: 'https://example.org/course', kind: 'curated-summary', content: 'This original seed discusses a different course concept and remains available until excluded.', section: 'Intro' }] };
const note = 'The violet pendulum stores energy in its spring. When released, stored energy becomes motion. This is an original instructional note about the violet pendulum.';
async function fakeIndex({ corpus }) {
  return { manifest: { corpusId: corpus.corpusId, chunkCount: corpus.sources.length, model: 'test-index', dimensions: 3 }, corpus,
    async search(query) { return { corpusId: corpus.corpusId, passages: corpus.sources.filter((source) => source.content.includes(query)).map((source) => ({ documentId: source.id, excerpt: source.content })) }; } };
}
async function temporary(t) {
  const base = path.resolve(os.tmpdir());
  const directory = await mkdtemp(path.join(base, 'coursementor-knowledge-test-'));
  t.after(async () => {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== base || !path.basename(resolved).startsWith('coursementor-knowledge-test-')) throw new Error('Unexpected test cleanup path.');
    await rm(resolved, { recursive: true, force: true });
  });
  return directory;
}

test('public import rejects local networks, credentials, custom ports, and alternate IP spellings', () => {
  for (const url of ['http://localhost/a', 'http://127.0.0.1/a', 'http://2130706433/a', 'http://0x7f000001/a', 'http://10.0.0.1/a', 'http://169.254.169.254/latest', 'http://[::1]/a', 'http://[::ffff:127.0.0.1]/a', 'http://[fc00::1]/a', 'file:///etc/passwd', 'https://user:password@example.org/a', 'https://example.org:4318/a']) {
    assert.throws(() => sourceUrl(url), undefined, url);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('100.64.0.1'), false);
});

test('DNS results are checked and a public address is pinned to the downloader', async () => {
  await assert.rejects(resolvePublicTarget('https://example.org/', async () => [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.2', family: 4 }]), /private/);
  let called = 0;
  const result = await fetchSource('https://example.org/course', {
    resolver: async () => { called++; return [{ address: '8.8.8.8', family: 4 }]; },
    downloader: async (target) => {
      assert.equal(target.address.address, '8.8.8.8');
      assert.equal(target.url.hostname, 'example.org');
      return { status: 200, type: 'text/plain', text: note };
    },
  });
  assert.equal(called, 1);
  assert.equal(result.text, note);
});

test('every redirect is revalidated before fetching and GitHub lecture files use raw text', async () => {
  let calls = 0;
  await assert.rejects(fetchSource('https://example.org/course', {
    resolver: async () => [{ address: '8.8.8.8', family: 4 }],
    downloader: async () => { calls++; return { status: 302, location: 'http://127.0.0.1:4318/admin/sources' }; },
  }), /Private|standard port/);
  assert.equal(calls, 1);
  await fetchSource('https://github.com/stanford-cs221/lectures/blob/main/mdp.py', {
    resolver: async (host) => { assert.equal(host, 'raw.githubusercontent.com'); return [{ address: '8.8.8.8', family: 4 }]; },
    downloader: async (target) => { assert.equal(target.url.pathname, '/stanford-cs221/lectures/main/mdp.py'); return { status: 200, type: 'text/plain', text: note }; },
  });
});

test('CS221 viewer links import authored Python text with the original lecture citation', async () => {
  const cases = [
    ['https://stanford-cs221.github.io/lectures/?trace=search', 'search'],
    ['https://stanford-cs221.github.io/lectures?trace=mdp', 'mdp'],
    ['https://stanford-cs221.github.io/lectures/index.html?trace=function_approximation&step=4#slide', 'function_approximation'],
  ];
  for (const [url, trace] of cases) {
    const fetchedUrl = `https://raw.githubusercontent.com/stanford-cs221/lectures/main/${trace}.py`;
    let calls = 0;
    const result = await fetchSource(url, {
      resolver: async (host) => {
        assert.equal(host, 'raw.githubusercontent.com');
        return [{ address: '8.8.8.8', family: 4 }];
      },
      downloader: async (target) => {
        calls++;
        assert.equal(target.url.href, fetchedUrl);
        assert.equal(target.address.address, '8.8.8.8');
        return { status: 200, type: 'text/plain', text: note };
      },
    });
    assert.equal(calls, 1);
    assert.equal(result.text, note);
    assert.equal(result.title, `CS221 lecture: ${trace.replaceAll('_', ' ')}`);
    assert.equal(result.url, sourceUrl(url).href);
    assert.equal(result.fetchedUrl, fetchedUrl);
  }
});

test('lecture-like URLs on unrelated hosts and paths retain normal HTML import behavior', async () => {
  for (const url of [
    'https://example.org/lectures/?trace=search',
    'https://stanford-cs221.github.io.example.org/lectures/?trace=search',
    'https://stanford-cs221.github.io/autumn2026/?trace=search',
    'https://stanford-cs221.github.io/lectures/other.html?trace=search',
  ]) {
    const result = await fetchSource(url, {
      resolver: async (host) => {
        assert.equal(host, new URL(url).hostname);
        return [{ address: '8.8.8.8', family: 4 }];
      },
      downloader: async (target) => {
        assert.equal(target.url.href, url);
        return { status: 200, type: 'text/html', text: `<title>Ordinary source</title><main>${note}</main>` };
      },
    });
    assert.equal(result.title, 'Ordinary source');
    assert.equal(result.text, note);
    assert.equal(result.url, url);
    assert.equal(result.fetchedUrl, url);
  }
});

test('missing, duplicate, and malformed CS221 trace names fail before network access', async () => {
  for (const query of [
    '', '?trace=', '?trace=search&trace=mdp', '?trace=search&trace=search',
    '?trace=../search', '?trace=%2E%2E%2Fsearch', '?trace=%252E%252E%252Fsearch',
    '?trace=search.py', '?trace=search%20', '?trace=https%3A%2F%2Fexample.org',
    `?trace=${'a'.repeat(81)}`,
  ]) {
    await assert.rejects(fetchSource(`https://stanford-cs221.github.io/lectures/${query}`, {
      resolver: async () => { assert.fail('Invalid trace names must not resolve a hostname'); },
      downloader: async () => { assert.fail('Invalid trace names must not download anything'); },
    }), (error) => error.status === 400 && /one valid trace name/.test(error.message));
  }
});

test('mapped lecture downloads still reject private DNS results and redirects', async () => {
  const url = 'https://stanford-cs221.github.io/lectures/?trace=search';
  await assert.rejects(fetchSource(url, {
    resolver: async () => [{ address: '10.0.0.2', family: 4 }],
    downloader: async () => { assert.fail('A mapped private target must never be fetched'); },
  }), /private/);
  let calls = 0;
  await assert.rejects(fetchSource(url, {
    resolver: async () => [{ address: '8.8.8.8', family: 4 }],
    downloader: async (target) => {
      calls++;
      assert.equal(target.url.hostname, 'raw.githubusercontent.com');
      return { status: 302, location: 'http://127.0.0.1/admin/sources' };
    },
  }), /Private/);
  assert.equal(calls, 1);
});

test('redirects into the CS221 viewer resolve to lecture text without losing provenance', async () => {
  const url = 'https://example.org/search-lecture';
  const fetchedUrl = 'https://raw.githubusercontent.com/stanford-cs221/lectures/main/search.py';
  const requested = [];
  const result = await fetchSource(url, {
    resolver: async () => [{ address: '8.8.8.8', family: 4 }],
    downloader: async (target) => {
      requested.push(target.url.href);
      return requested.length === 1
        ? { status: 302, location: 'https://stanford-cs221.github.io/lectures/?trace=search' }
        : { status: 200, type: 'text/plain', text: note };
    },
  });
  assert.deepEqual(requested, [url, fetchedUrl]);
  assert.equal(result.text, note);
  assert.equal(result.title, 'CS221 lecture: search');
  assert.equal(result.url, url);
  assert.equal(result.fetchedUrl, fetchedUrl);
});

test('lecture citation and fetched source survive draft persistence without being published', async (t) => {
  const dataPath = await temporary(t);
  const url = 'https://stanford-cs221.github.io/lectures/?trace=search';
  const fetchedUrl = 'https://raw.githubusercontent.com/stanford-cs221/lectures/main/search.py';
  const settings = {
    dataPath, indexFactory: fakeIndex, seedReader: async () => seed,
    sourceFetcher: (value) => fetchSource(value, {
      resolver: async () => [{ address: '8.8.8.8', family: 4 }],
      downloader: async () => ({ status: 200, type: 'text/plain', text: note }),
    }),
  };
  const store = await openKnowledgeStore(settings);
  const { source } = await store.preview({ url });
  const restarted = await openKnowledgeStore(settings);
  const persisted = restarted.state().sources.find((item) => item.id === source.id);
  assert.equal(persisted.status, 'draft');
  assert.equal(persisted.title, 'CS221 lecture: search');
  assert.equal(persisted.url, url);
  assert.equal(persisted.fetchedUrl, fetchedUrl);
  assert.equal(persisted.chunks[0].content, note);
  assert.equal((await restarted.search('violet pendulum')).passages.length, 0);
  assert.doesNotMatch(JSON.stringify(restarted.corpus()), /violet pendulum/);
});

test('DNS resolution is bounded by the same import deadline as the download', async () => {
  const started = Date.now();
  await assert.rejects(fetchSource('https://example.org/course', {
    timeoutMs: 15,
    resolver: async () => new Promise(() => {}),
    downloader: async () => { assert.fail('An unresolved target must never be fetched'); },
  }), (error) => error.status === 408);
  assert.ok(Date.now() - started < 1000);
});

test('HTML imports extract readable text without script execution or hidden navigation', () => {
  const result = extractHtml('<html><head><title>Learning &amp; motion</title></head><body><nav>Navigation leak</nav><main><h1>Energy</h1><p>Stored &amp; released energy.</p><script>globalThis.secret = 1</script><p hidden>Hidden leak</p><div aria-hidden="true">Hidden aria</div></main></body></html>');
  assert.equal(result.title, 'Learning & motion');
  assert.match(result.text, /Stored & released energy/);
  assert.doesNotMatch(result.text, /secret|Hidden|Navigation/);
  assert.equal(globalThis.secret, undefined);
  const chunks = chunkText(('This is a complete concept sentence. ').repeat(150));
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((content) => content.length <= 900 && content.trim()));
});

test('drafts stay private until publication, exclusions persist, and descriptions are not evidence', async (t) => {
  const dataPath = await temporary(t);
  const settings = { dataPath, indexFactory: fakeIndex, seedReader: async () => seed };
  const store = await openKnowledgeStore(settings);
  await assert.rejects(store.preview({ title: 'Topic', description: 'Explain everything about learning.' }), /description alone/);
  const { source } = await store.preview({ title: 'Violet pendulum', text: note, description: 'DESCRIBE-ONLY-SECRET' });
  assert.equal(source.status, 'draft');
  assert.equal((await store.search('violet pendulum')).passages.length, 0);
  assert.doesNotMatch(JSON.stringify(store.corpus()), /violet pendulum|DESCRIBE-ONLY-SECRET/);
  await store.changeSource({ id: source.id, action: 'publish' });
  assert.ok((await store.search('violet pendulum')).passages.length > 0);
  assert.doesNotMatch(JSON.stringify(store.corpus()), /DESCRIBE-ONLY-SECRET/);
  await store.changeSource({ id: source.id, action: 'exclude' });
  assert.equal((await store.search('violet pendulum')).passages.length, 0);
  const restarted = await openKnowledgeStore(settings);
  assert.equal(restarted.state().sources.find((item) => item.id === source.id).status, 'excluded');
  assert.equal((await restarted.search('violet pendulum')).passages.length, 0);
  assert.equal(JSON.parse(await readFile(path.join(dataPath, 'knowledge.json'), 'utf8')).sources.length, 2);
});

test('failed index publication preserves the previous searchable state and does not publish draft text', async (t) => {
  const dataPath = await temporary(t);
  let builds = 0;
  const store = await openKnowledgeStore({ dataPath, seedReader: async () => seed, indexFactory: async (options) => { if (++builds > 1) throw new Error('Simulated index failure'); return fakeIndex(options); } });
  const { source } = await store.preview({ title: 'Violet pendulum', text: note });
  await assert.rejects(store.changeSource({ id: source.id, action: 'publish' }), /Simulated/);
  assert.equal(store.state().sources.find((item) => item.id === source.id).status, 'draft');
  assert.equal((await store.search('violet pendulum')).passages.length, 0);
  assert.equal(store.corpus().sources.length, 1);
});

test('admin guidance persists but citations and official-policy referral remain mandatory', async (t) => {
  const dataPath = await temporary(t);
  const options = { dataPath, indexFactory: fakeIndex, seedReader: async () => seed };
  const store = await openKnowledgeStore(options);
  await store.setPolicy({ ...DEFAULT_POLICY, courseName: 'Published course', allowHints: false, requireCitations: false, referCourseRules: false });
  assert.equal(store.policy().allowHints, false);
  assert.equal(store.policy().requireCitations, true);
  assert.equal(store.policy().referCourseRules, true);
  assert.equal((await openKnowledgeStore(options)).policy().courseName, 'Published course');
  assert.equal(store.corpus().title, 'Published course');
  assert.deepEqual(store.corpus().sources[0].topics, ['Published course']);
});

test('illustrative seed notes retain their source type in the published corpus', async (t) => {
  const dataPath = await temporary(t);
  const illustrativeSeed = structuredClone(seed);
  illustrativeSeed.sources[0].sourceType = 'illustrative-note';
  const store = await openKnowledgeStore({ dataPath, indexFactory: fakeIndex, seedReader: async () => illustrativeSeed });
  assert.equal(store.corpus().sources[0].sourceType, 'illustrative-note');
});

test('HTTP admin reads and writes require a configured bearer key; public drafts remain hidden', async (t) => {
  const dataPath = await temporary(t);
  const knowledge = await openKnowledgeStore({ dataPath, indexFactory: fakeIndex, seedReader: async () => seed });
  const adminToken = 'testing-only-not-a-real-secret-key';
  const server = createRagServer({ runtime: { store: await fakeIndex({ corpus: seed }), knowledge, status: 'ready', progress: 'Ready' }, adminToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const preview = { title: 'Violet pendulum', text: note };
  assert.equal((await fetch(`${base}/admin/sources`)).status, 401);
  assert.equal((await fetch(`${base}/admin/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid' }, body: JSON.stringify(preview) })).status, 401);
  assert.equal(authorizedAdmin({ authorization: `Bearer ${adminToken}` }, ''), false);
  const result = await fetch(`${base}/admin/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify(preview) });
  assert.equal(result.status, 201);
  assert.doesNotMatch(await (await fetch(`${base}/published/corpus`)).text(), /violet pendulum/);
  const { source } = await result.json();
  const published = await fetch(`${base}/admin/sources`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ id: source.id, action: 'publish' }) });
  assert.equal(published.status, 200);
  assert.match(await (await fetch(`${base}/published/corpus`)).text(), /violet pendulum/);
  const search = await fetch(`${base}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'violet pendulum', collection: 'published' }) });
  assert.equal((await search.json()).passages.length, 1);
});
