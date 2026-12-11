// Baza wiedzy Jarvisa: prompty, skille, opisy aplikacji, dokumenty.
// Indeks (tytuł, typ, tagi, podgląd) jest w głównym stanie, treść każdego dokumentu – pod osobnym kluczem.

export const KB_TYPES = {
  prompt: 'Prompt',
  skill: 'Skill',
  aplikacja: 'Aplikacja',
  projekt: 'Projekt',
  dokument: 'Dokument',
  notatka: 'Notatka',
};
const MAX_CONTENT = 400_000; // znaków na dokument
const cache = new Map(); // id → treść (żeby wyszukiwanie nie czytało bazy za każdym razem)

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l');

function cleanTags(tags) {
  const arr = Array.isArray(tags) ? tags : String(tags || '').split(/[,#]/);
  return [...new Set(arr.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
}

function guessType(title, content) {
  const f = norm(`${title} ${content.slice(0, 400)}`);
  if (/skill\.md|^---\s*\nname:|\bskill\b/.test(f)) return 'skill';
  if (/\bprompt\b|jestes |you are /.test(f)) return 'prompt';
  if (/\baplikacj|\bapp\b|readme/.test(f)) return 'aplikacja';
  return 'dokument';
}

function indexEntry(id, { title, type, tags, content }, createdAt, now) {
  return {
    id,
    title,
    type,
    tags,
    size: content.length,
    preview: content.replace(/\s+/g, ' ').trim().slice(0, 180),
    createdAt,
    updatedAt: now.toISOString(),
  };
}

export async function addDoc(store, { title, type, tags, content }, now = new Date()) {
  content = String(content || '').slice(0, MAX_CONTENT);
  title = String(title || '').trim() || content.split('\n')[0].slice(0, 80) || 'Bez tytułu';
  if (!content.trim()) throw new Error('Pusty dokument.');
  type = KB_TYPES[type] ? type : guessType(title, content);
  tags = cleanTags(tags);
  const id = store.newId();
  await store.setDoc(id, { id, title, type, tags, content });
  cache.set(id, content);
  store.state.kb ||= [];
  store.state.kb.push(indexEntry(id, { title, type, tags, content }, now.toISOString(), now));
  store.save();
  return store.state.kb.at(-1);
}

export async function updateDoc(store, id, patch, now = new Date()) {
  id = Number(id);
  const i = (store.state.kb || []).findIndex((d) => d.id === id);
  if (i < 0) return null;
  const doc = (await store.getDoc(id)) || { id, content: '' };
  const next = {
    id,
    title: patch.title !== undefined ? String(patch.title).trim() || doc.title : store.state.kb[i].title,
    type: patch.type && KB_TYPES[patch.type] ? patch.type : store.state.kb[i].type,
    tags: patch.tags !== undefined ? cleanTags(patch.tags) : store.state.kb[i].tags,
    content: patch.content !== undefined ? String(patch.content).slice(0, MAX_CONTENT) : doc.content,
  };
  await store.setDoc(id, next);
  cache.set(id, next.content);
  store.state.kb[i] = indexEntry(id, next, store.state.kb[i].createdAt, now);
  store.save();
  return store.state.kb[i];
}

export async function deleteDoc(store, id) {
  id = Number(id);
  const i = (store.state.kb || []).findIndex((d) => d.id === id);
  if (i < 0) return null;
  const [entry] = store.state.kb.splice(i, 1);
  await store.delDoc(id);
  cache.delete(id);
  store.save();
  return entry;
}

export async function getDoc(store, id) {
  id = Number(id);
  const entry = (store.state.kb || []).find((d) => d.id === id);
  if (!entry) return null;
  const doc = await store.getDoc(id);
  const content = doc?.content ?? '';
  cache.set(id, content);
  return { ...entry, content };
}

async function contentOf(store, id) {
  if (!cache.has(id)) cache.set(id, (await store.getDoc(id))?.content ?? '');
  return cache.get(id);
}

/** Proste wyszukiwanie po słowach: tytuł i tagi ważą więcej niż treść. Zwraca wyniki z fragmentem. */
export async function searchDocs(store, query, { limit = 8 } = {}) {
  const words = norm(query).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const results = [];
  for (const entry of store.state.kb || []) {
    const content = await contentOf(store, entry.id);
    if (!words.length) {
      results.push({ entry, score: 0, snippet: entry.preview });
      continue;
    }
    const head = norm(`${entry.title} ${entry.tags.join(' ')} ${entry.type}`);
    const body = norm(content);
    let score = 0;
    let firstHit = -1;
    for (const w of words) {
      if (head.includes(w)) score += 5;
      const at = body.indexOf(w);
      if (at >= 0) {
        score += 1 + Math.min(4, body.split(w).length - 2);
        if (firstHit < 0 || at < firstHit) firstHit = at;
      }
    }
    if (score > 0) {
      const from = Math.max(0, firstHit - 120);
      const snippet = firstHit >= 0 ? content.slice(from, from + 360).replace(/\s+/g, ' ').trim() : entry.preview;
      results.push({ entry, score, snippet });
    }
  }
  results.sort((a, b) => b.score - a.score || b.entry.updatedAt.localeCompare(a.entry.updatedAt));
  return results.slice(0, limit);
}

/** Lista tytułów do kontekstu AI (żeby Jarvis wiedział, co ma w bazie). */
export function kbOverview(state, max = 60) {
  const kb = state.kb || [];
  if (!kb.length) return '(pusto)';
  const lines = kb.slice(-max).map((d) => `- [id=${d.id}] ${KB_TYPES[d.type] || d.type}: ${d.title}${d.tags.length ? ` (#${d.tags.join(' #')})` : ''}`);
  if (kb.length > max) lines.unshift(`(pokazano ${max} z ${kb.length} – resztę znajdziesz narzędziem search_knowledge)`);
  return lines.join('\n');
}
