import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import { getDoc } from '../server/knowledge.js';
import { _setFetch, syncGithub, syncSummary, readRepoFile } from '../server/github.js';

process.env.GITHUB_TOKEN = 'test-token';

function fakeGithub(repos) {
  const calls = [];
  _setFetch(async (url, opts) => {
    calls.push(url);
    assert.match(opts.headers.Authorization, /^Bearer test-token$/);
    const path = url.replace('https://api.github.com', '');
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    if (path.startsWith('/user/repos')) return json(path.includes('page=1') ? repos() : []);
    const m = /^\/repos\/([^/]+\/[^/]+)\/(.*)$/.exec(path);
    const r = repos().find((x) => x.full_name === m[1]);
    if (m[2] === 'readme') return json(`# ${r.name}\nOpis projektu ${r.name}.`);
    if (m[2].startsWith('commits')) return json([{ commit: { message: `zmiana w ${r.name}\nszczegóły`, author: { date: '2026-12-05T10:00:00Z' } } }]);
    if (m[2].startsWith('git/trees')) return json({ tree: [{ type: 'blob', path: 'src/index.js' }, { type: 'blob', path: 'node_modules/x/y.js' }] });
    if (m[2] === 'contents/package.json') return json('{"scripts":{"start":"node ."},"dependencies":{"express":"5"}}');
    if (m[2] === 'contents/src/index.js') return json('console.log("hej")');
    return json({ message: 'Not Found' }, 404);
  });
  return calls;
}

const repo = (name, pushed) => ({
  name, full_name: `szef/${name}`, private: true, description: `Projekt ${name}`, html_url: `https://github.com/szef/${name}`,
  language: 'JavaScript', default_branch: 'main', created_at: '2026-01-01T00:00:00Z', pushed_at: pushed, topics: [], archived: false,
});

test('GitHub: wczytuje repo, pomija niezmienione, aktualizuje i usuwa', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  let list = [repo('Jarvis', '2026-12-05T10:00:00Z'), repo('ovb', '2026-12-01T10:00:00Z')];
  fakeGithub(() => list);

  let r = await syncGithub(store);
  assert.deepEqual(r.added, ['Jarvis', 'ovb']);
  assert.equal(store.state.kb.length, 2);
  const doc = await getDoc(store, store.state.github.repos['szef/Jarvis'].docId);
  assert.equal(doc.type, 'projekt');
  assert.match(doc.content, /Opis projektu Jarvis/);
  assert.match(doc.content, /src\/index\.js/);
  assert.doesNotMatch(doc.content, /node_modules/);
  assert.match(doc.content, /Zależności: express/);
  assert.match(doc.content, /2026-12-05 zmiana w Jarvis$/m);

  r = await syncGithub(store);
  assert.equal(r.unchanged, 2);
  assert.equal(r.added.length + r.updated.length, 0);

  list = [repo('Jarvis', '2026-12-06T09:00:00Z')];
  r = await syncGithub(store);
  assert.deepEqual(r.updated, ['Jarvis']);
  assert.deepEqual(r.removed, ['ovb']);
  assert.equal(store.state.kb.length, 1);
  assert.match(syncSummary(r), /zaktualizowane: Jarvis/);

  assert.equal(await readRepoFile(store, 'jarvis', 'src/index.js'), 'console.log("hej")');
  await assert.rejects(readRepoFile(store, 'nieznane', 'a.js'), /Nie znam/);
});

test('GitHub: filtr GITHUB_REPOS i błąd tokenu', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  process.env.GITHUB_REPOS = 'ovb';
  fakeGithub(() => [repo('Jarvis', 'a'), repo('ovb', 'b')]);
  const r = await syncGithub(store);
  assert.deepEqual(r.added, ['ovb']);
  delete process.env.GITHUB_REPOS;

  _setFetch(async () => ({ ok: false, status: 401, statusText: 'Unauthorized' }));
  await assert.rejects(syncGithub(store), /zły albo wygasły GITHUB_TOKEN/);
  assert.match(store.state.github.lastError, /GITHUB_TOKEN/);
});

test('usunięty projekt nie wraca przy synchronizacji, a przywrócony wraca', async () => {
  const { hideRepoOfDoc, unhideRepo } = await import('../server/github.js');
  const store = new Store(new MemoryBackend());
  await store.load();
  fakeGithub(() => [repo('Jarvis', 'a'), repo('ovb', 'b')]);
  await syncGithub(store);
  const doc = store.state.kb.find((d) => d.title === 'ovb (GitHub)');
  assert.equal(hideRepoOfDoc(store, doc.id), 'szef/ovb');
  const { deleteDoc } = await import('../server/knowledge.js');
  await deleteDoc(store, doc.id);
  let r = await syncGithub(store);
  assert.deepEqual(r.added, []);
  assert.ok(!store.state.kb.some((d) => d.title === 'ovb (GitHub)'));
  unhideRepo(store, 'szef/ovb');
  r = await syncGithub(store);
  assert.deepEqual(r.added, ['ovb']);
});

test('GITHUB_IGNORE usuwa i pomija wskazane repo', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  fakeGithub(() => [repo('Jarvis', 'a'), repo('ovb', 'b')]);
  await syncGithub(store);
  process.env.GITHUB_IGNORE = 'ovb';
  const r = await syncGithub(store);
  delete process.env.GITHUB_IGNORE;
  assert.deepEqual(r.removed, ['ovb']);
});

test('GITHUB_ALIASES nadaje czytelną nazwę projektu', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  fakeGithub(() => [repo('stomatolog-x', 'a')]);
  await syncGithub(store);
  process.env.GITHUB_ALIASES = 'stomatolog-x=OVB – aplikacja wewnętrzna (CRM)';
  const r = await syncGithub(store);
  delete process.env.GITHUB_ALIASES;
  assert.deepEqual(r.updated, ['stomatolog-x']);
  const d = store.state.kb[0];
  assert.equal(d.title, 'OVB – aplikacja wewnętrzna (CRM) (GitHub: stomatolog-x)');
  assert.match((await getDoc(store, d.id)).content, /^To repozytorium to: OVB/);
});

test('przegląd gałęzi i pull requestów', async () => {
  const { branchesOverview } = await import('../server/github.js');
  const store = new Store(new MemoryBackend());
  await store.load();
  fakeGithub(() => [repo('Jarvis', 'a')]);
  await syncGithub(store);
  _setFetch(async (url) => {
    const json = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
    if (url.includes('/branches')) return json([{ name: 'main', commit: { sha: 's1' } }, { name: 'claude/nowa', commit: { sha: 's2' } }]);
    if (url.includes('/pulls')) return json([{ number: 7, title: 'Nowa funkcja', draft: true, head: { ref: 'claude/nowa' }, base: { ref: 'main' }, updated_at: '2026-12-08T10:00:00Z', html_url: 'https://github.com/szef/Jarvis/pull/7' }]);
    if (url.includes('/commits/s2')) return json({ commit: { author: { date: '2026-12-08T10:00:00Z' }, message: 'dodaj formularz' } });
    return json({ commit: { author: { date: '2026-12-01T10:00:00Z' }, message: 'start' } });
  });
  const out = await branchesOverview(store, 'Jarvis');
  assert.match(out, /szef\/Jarvis – gałęzie: 2/);
  assert.ok(out.indexOf('claude/nowa') < out.indexOf('- main'));
  assert.match(out, /#7 Nowa funkcja \(szkic\)/);
});
