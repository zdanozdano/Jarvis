// GitHub → baza wiedzy. Jarvis sam czyta repozytoria szefa (opis, README, struktura, ostatnie zmiany)
// i trzyma o każdym dokument typu „projekt”. Odświeża co kilka godzin; repo bez zmian pomija.
//
// Render → Environment:
//   GITHUB_TOKEN  – token tylko do odczytu (Contents: read, Metadata: read)
//   GITHUB_REPOS  – opcjonalnie: lista repo po przecinku (np. "Jarvis,ovb-app"); puste = wszystkie

import { addDoc, updateDoc, deleteDoc } from './knowledge.js';

const API = 'https://api.github.com';
const EVERY_MS = 3 * 60 * 60 * 1000; // co 3 godziny
const MAX_REPOS = 100;
const MAX_README = 60_000;
const MAX_TREE = 300;
const SKIP_PATH = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor|__pycache__|\.venv|coverage)(\/|$)/;

let fetchImpl = (...a) => globalThis.fetch(...a);
export const _setFetch = (f) => (fetchImpl = f);

export const githubEnabled = () => Boolean(process.env.GITHUB_TOKEN?.trim());

async function gh(path, { raw = false } = {}) {
  const res = await fetchImpl(`${API}${path}`, {
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN.trim()}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jarvis-assistant',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404 || res.status === 409) return null; // brak pliku / puste repo
  if (!res.ok) {
    const msg = res.status === 401 ? 'zły albo wygasły GITHUB_TOKEN' : `${res.status} ${res.statusText}`;
    throw new Error(`GitHub: ${msg}`);
  }
  return raw ? res.text() : res.json();
}

function wanted(repo) {
  const list = (process.env.GITHUB_REPOS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  return list.includes(repo.name.toLowerCase()) || list.includes(repo.full_name.toLowerCase());
}

// Czytelne nazwy dla repo o mylących nazwach: GITHUB_ALIASES="repo=Nazwa; repo2=Nazwa 2"
function aliasFor(repo) {
  for (const pair of (process.env.GITHUB_ALIASES || '').split(/[;\n]/)) {
    const [k, ...v] = pair.split('=');
    if (!k?.trim() || !v.length) continue;
    const key = k.trim().toLowerCase();
    if (key === repo.name.toLowerCase() || key === repo.full_name.toLowerCase()) return v.join('=').trim();
  }
  return '';
}

// Repo ukryte przez szefa (usunięte w Bazie wiedzy) + GITHUB_IGNORE z ustawień serwera
function hiddenSet(state) {
  const env = (process.env.GITHUB_IGNORE || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return new Set([...env, ...(state.github?.hidden || []).map((x) => x.toLowerCase())]);
}
const isHidden = (set, repo) => set.has(repo.full_name.toLowerCase()) || set.has(repo.name.toLowerCase());

/** Usunięcie dokumentu repo → repo trafia na listę ukrytych i nie wraca przy synchronizacji. */
export function hideRepoOfDoc(store, docId) {
  const g = store.state.github;
  if (!g?.repos) return null;
  const full = Object.keys(g.repos).find((n) => g.repos[n].docId === Number(docId));
  if (!full) return null;
  delete g.repos[full];
  g.hidden = [...new Set([...(g.hidden || []), full])];
  return full;
}

export function unhideRepo(store, full) {
  const g = (store.state.github ||= { repos: {}, lastSync: null, lastError: null });
  g.hidden = (g.hidden || []).filter((n) => n.toLowerCase() !== String(full).toLowerCase());
  store.save();
}

export async function listRepos() {
  const repos = [];
  for (let page = 1; page <= 3 && repos.length < MAX_REPOS; page++) {
    const batch = await gh(`/user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`);
    if (!batch?.length) break;
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.filter((r) => !r.archived && wanted(r)).slice(0, MAX_REPOS);
}

const day = (iso) => (iso ? iso.slice(0, 10) : '?');

/** Składa dokument o repozytorium. */
export async function describeRepo(repo) {
  const p = `/repos/${repo.full_name}`;
  const [readme, commits, tree, pkg] = await Promise.all([
    gh(`${p}/readme`, { raw: true }).catch(() => null),
    gh(`${p}/commits?per_page=12`).catch(() => null),
    gh(`${p}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`).catch(() => null),
    gh(`${p}/contents/package.json`, { raw: true }).catch(() => null),
  ]);

  const paths = (tree?.tree || []).filter((t) => t.type === 'blob' && !SKIP_PATH.test(t.path)).map((t) => t.path);
  const lines = [
    `# ${repo.full_name}`,
    repo.description ? `Opis: ${repo.description}` : null,
    `Link: ${repo.html_url}`,
    `Widoczność: ${repo.private ? 'prywatne' : 'publiczne'} · język: ${repo.language || '?'} · gałąź: ${repo.default_branch}`,
    `Utworzone: ${day(repo.created_at)} · ostatnia zmiana: ${day(repo.pushed_at)}`,
    repo.homepage ? `Strona: ${repo.homepage}` : null,
    repo.topics?.length ? `Tematy: ${repo.topics.join(', ')}` : null,
  ];
  if (commits?.length) {
    lines.push('', '## Ostatnie zmiany');
    for (const c of commits) lines.push(`- ${day(c.commit.author?.date)} ${c.commit.message.split('\n')[0].slice(0, 140)}`);
  }
  if (paths.length) {
    lines.push('', `## Pliki (${paths.length}${paths.length > MAX_TREE ? `, pokazano ${MAX_TREE}` : ''})`, paths.slice(0, MAX_TREE).join('\n'));
  }
  if (pkg) {
    try {
      const j = JSON.parse(pkg);
      const deps = Object.keys({ ...j.dependencies, ...j.devDependencies });
      lines.push('', '## package.json', `Skrypty: ${Object.keys(j.scripts || {}).join(', ') || '-'}`, `Zależności: ${deps.join(', ') || '-'}`);
    } catch { /* niepoprawny package.json – pomiń */ }
  }
  if (readme) {
    lines.push('', '## README', readme.length > MAX_README ? `${readme.slice(0, MAX_README)}\n…(ucięte)` : readme);
  }
  return lines.filter((l) => l !== null).join('\n');
}

/**
 * Synchronizacja: nowe repo → nowy dokument, zmienione → aktualizacja, usunięte → usunięcie.
 * force = przebuduj wszystko, nawet bez zmian.
 */
export async function syncGithub(store, { force = false, now = new Date() } = {}) {
  if (!githubEnabled()) throw new Error('Brak GITHUB_TOKEN w ustawieniach serwera.');
  const s = store.state;
  s.github ||= { repos: {}, lastSync: null, lastError: null };
  const known = s.github.repos;
  const result = { added: [], updated: [], removed: [], unchanged: 0 };
  try {
    const hidden = hiddenSet(s);
    const repos = (await listRepos()).filter((r) => !isHidden(hidden, r));
    const seen = new Set();
    for (const repo of repos) {
      seen.add(repo.full_name);
      const rec = known[repo.full_name];
      const docExists = rec && (s.kb || []).some((d) => d.id === rec.docId);
      const alias = aliasFor(repo);
      if (!force && docExists && rec.pushedAt === repo.pushed_at && (rec.alias || '') === alias) { result.unchanged++; continue; }
      const described = await describeRepo(repo);
      const content = alias ? `To repozytorium to: ${alias} (nazwa repo „${repo.name}” jest myląca).\n\n${described}` : described;
      const fields = {
        title: alias ? `${alias} (GitHub: ${repo.name})` : `${repo.name} (GitHub)`,
        type: 'projekt',
        tags: ['github', repo.language, ...(repo.topics || [])].filter(Boolean),
        content,
      };
      if (docExists) {
        await updateDoc(store, rec.docId, fields, now);
        result.updated.push(repo.name);
      } else {
        const d = await addDoc(store, fields, now);
        known[repo.full_name] = { docId: d.id };
        result.added.push(repo.name);
      }
      Object.assign(known[repo.full_name], { pushedAt: repo.pushed_at, syncedAt: now.toISOString(), alias });
    }
    for (const name of Object.keys(known)) {
      if (seen.has(name)) continue;
      await deleteDoc(store, known[name].docId);
      delete known[name];
      result.removed.push(name.split('/')[1]);
    }
    s.github.lastSync = now.toISOString();
    s.github.lastError = null;
    store.save();
    return result;
  } catch (e) {
    s.github.lastError = e.message;
    store.save();
    throw e;
  }
}

export function syncSummary(r) {
  const parts = [];
  if (r.added.length) parts.push(`nowe: ${r.added.join(', ')}`);
  if (r.updated.length) parts.push(`zaktualizowane: ${r.updated.join(', ')}`);
  if (r.removed.length) parts.push(`usunięte: ${r.removed.join(', ')}`);
  parts.push(`bez zmian: ${r.unchanged}`);
  return `GitHub zsynchronizowany – ${parts.join('; ')}.`;
}

const repoFullName = (store, repo) => (repo.includes('/')
  ? repo
  : Object.keys(store.state.github?.repos || {}).find((n) => n.split('/')[1].toLowerCase() === repo.toLowerCase()));

/** Przegląd gałęzi i otwartych pull requestów (jedno repo albo wszystkie znane). */
export async function branchesOverview(store, repo = '') {
  if (!githubEnabled()) throw new Error('Brak GITHUB_TOKEN w ustawieniach serwera.');
  const names = repo ? [repoFullName(store, repo)] : Object.keys(store.state.github?.repos || {});
  if (!names.length || !names[0]) throw new Error(repo ? `Nie znam repozytorium „${repo}”.` : 'Brak projektów z GitHuba.');
  const day = (d) => (d ? new Date(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : '?');
  const out = [];
  for (const full of names) {
    const [branches, pulls] = await Promise.all([
      gh(`/repos/${full}/branches?per_page=50`).catch(() => []),
      gh(`/repos/${full}/pulls?state=open&per_page=20`).catch(() => null),
    ]);
    const details = await Promise.all((branches || []).slice(0, 15).map((b) =>
      gh(`/repos/${full}/commits/${encodeURIComponent(b.commit.sha)}`).then((c) => ({ name: b.name, date: c?.commit?.author?.date, msg: c?.commit?.message?.split('\n')[0] })).catch(() => ({ name: b.name }))));
    details.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    out.push(`## ${full} – gałęzie: ${(branches || []).length}${(branches || []).length > 15 ? ' (pokazuję 15 najnowszych)' : ''}`);
    for (const d of details) out.push(`- ${d.name} · ${day(d.date)} · ${(d.msg || '').slice(0, 100)}`);
    if (pulls === null) out.push('Pull requesty: brak dostępu – token GitHuba potrzebuje uprawnienia „Pull requests: Read”.');
    else if (pulls.length) {
      out.push('Otwarte pull requesty:');
      for (const pr of pulls) out.push(`- #${pr.number} ${pr.title}${pr.draft ? ' (szkic)' : ''} · ${pr.head?.ref} → ${pr.base?.ref} · ${day(pr.updated_at)} · ${pr.html_url}`);
    } else out.push('Otwarte pull requesty: brak');
    out.push('');
  }
  return out.join('\n');
}

/** Czyta jeden plik z repo (do głębszej analizy na prośbę szefa). */
export async function readRepoFile(store, repo, path) {
  if (!githubEnabled()) throw new Error('Brak GITHUB_TOKEN w ustawieniach serwera.');
  const full = repo.includes('/')
    ? repo
    : Object.keys(store.state.github?.repos || {}).find((n) => n.split('/')[1].toLowerCase() === repo.toLowerCase());
  if (!full) throw new Error(`Nie znam repozytorium „${repo}”. Najpierw synchronizacja GitHuba.`);
  const clean = String(path || '').replace(/^\/+/, '');
  const text = await gh(`/repos/${full}/contents/${clean.split('/').map(encodeURIComponent).join('/')}`, { raw: true });
  if (text == null) throw new Error(`Nie ma pliku ${clean} w ${full}.`);
  return text.length > 40000 ? `${text.slice(0, 40000)}\n…(ucięte, plik ma ${text.length} znaków)` : text;
}

export function githubStatus(state) {
  const g = state.github || {};
  return {
    enabled: githubEnabled(),
    repos: Object.keys(g.repos || {}).length,
    lastSync: g.lastSync || null,
    lastError: g.lastError || null,
    hidden: g.hidden || [],
  };
}

export function startGithubSync(store) {
  if (!githubEnabled()) {
    console.log('[github] brak GITHUB_TOKEN – synchronizacja wyłączona');
    return () => {};
  }
  const run = () =>
    syncGithub(store)
      .then((r) => console.log(`[github] ${syncSummary(r)}`))
      .catch((e) => console.error('[github]', e.message));
  const first = setTimeout(run, 20_000);
  const timer = setInterval(run, EVERY_MS);
  return () => { clearTimeout(first); clearInterval(timer); };
}
