// Wiedza wbudowana: pliki .md z katalogu knowledge/ trafiają do bazy wiedzy przy starcie.
// Nowy plik → nowy dokument, zmieniony plik → aktualizacja, usunięty plik → dokument usunięty.
// Pierwsza linia może mieć nagłówek: <!-- typ: skill; tagi: trading, ict -->

import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDoc, updateDoc, deleteDoc } from './knowledge.js';

export const KNOWLEDGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'knowledge');

/** Rozbiera plik: nagłówek (typ, tagi), tytuł z pierwszego „# ”, treść bez nagłówka. */
export function parseSeedFile(name, text) {
  let content = String(text).replace(/^﻿/, '');
  let type = 'dokument';
  let tags = [];
  const head = /^<!--([\s\S]*?)-->\s*\n?/.exec(content);
  if (head) {
    content = content.slice(head[0].length);
    for (const part of head[1].split(';')) {
      const [k, v = ''] = part.split(':').map((s) => s.trim());
      if (/^(typ|type)$/i.test(k)) type = v;
      if (/^(tagi|tags)$/i.test(k)) tags = v.split(',').map((t) => t.trim()).filter(Boolean);
    }
  }
  const title = /^#\s+(.+)$/m.exec(content)?.[1].trim() || name.replace(/\.md$/i, '');
  return { title, type, tags: [...new Set([...tags, 'wbudowane'])], content };
}

export async function seedKnowledge(store, dir = KNOWLEDGE_DIR) {
  let files;
  try {
    files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith('.md')).sort();
  } catch {
    return { added: [], updated: [], removed: [] };
  }
  const s = store.state;
  s.seeds ||= {};
  const res = { added: [], updated: [], removed: [] };
  for (const f of files) {
    const text = await readFile(join(dir, f), 'utf8');
    const hash = createHash('sha1').update(text).digest('hex');
    const rec = s.seeds[f];
    if (rec?.hidden) continue; // szef usunął ten dokument – nie przywracamy
    const exists = rec && (s.kb || []).some((d) => d.id === rec.docId);
    if (exists && rec.hash === hash) continue;
    const doc = parseSeedFile(f, text);
    if (exists) {
      await updateDoc(store, rec.docId, doc);
      rec.hash = hash;
      res.updated.push(f);
    } else {
      const d = await addDoc(store, doc);
      s.seeds[f] = { docId: d.id, hash };
      res.added.push(f);
    }
  }
  for (const f of Object.keys(s.seeds)) {
    if (files.includes(f)) continue;
    if (!s.seeds[f].hidden) await deleteDoc(store, s.seeds[f].docId);
    delete s.seeds[f];
    res.removed.push(f);
  }
  if (res.added.length + res.updated.length + res.removed.length) store.save();
  return res;
}

/** Szef usunął dokument wbudowany – zapamiętaj, żeby nie wrócił przy następnym starcie. */
export function hideSeedOfDoc(store, docId) {
  const seeds = store.state.seeds || {};
  const f = Object.keys(seeds).find((k) => seeds[k].docId === Number(docId));
  if (f) seeds[f].hidden = true;
  return f || null;
}
