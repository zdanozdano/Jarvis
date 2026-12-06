import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, MemoryBackend } from '../server/store.js';
import { getDoc } from '../server/knowledge.js';
import { seedKnowledge, parseSeedFile, KNOWLEDGE_DIR } from '../server/seed.js';

test('nagłówek pliku: typ, tagi, tytuł', () => {
  const d = parseSeedFile('a.md', '<!-- typ: skill; tagi: trading, ict -->\n# Checklista\ntreść');
  assert.equal(d.type, 'skill');
  assert.equal(d.title, 'Checklista');
  assert.deepEqual(d.tags, ['trading', 'ict', 'wbudowane']);
  assert.doesNotMatch(d.content, /<!--/);
});

test('wiedza wbudowana: dodaje, pomija bez zmian, aktualizuje, usuwa', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kb-'));
  const store = new Store(new MemoryBackend());
  await store.load();
  await writeFile(join(dir, 'a.md'), '# A\njeden');
  await writeFile(join(dir, 'b.md'), '# B\ndwa');
  let r = await seedKnowledge(store, dir);
  assert.deepEqual(r.added, ['a.md', 'b.md']);
  r = await seedKnowledge(store, dir);
  assert.equal(r.added.length + r.updated.length, 0);
  await writeFile(join(dir, 'a.md'), '# A\njeden poprawiony');
  await rm(join(dir, 'b.md'));
  r = await seedKnowledge(store, dir);
  assert.deepEqual(r.updated, ['a.md']);
  assert.deepEqual(r.removed, ['b.md']);
  assert.equal(store.state.kb.length, 1);
  assert.match((await getDoc(store, store.state.seeds['a.md'].docId)).content, /poprawiony/);
  await rm(dir, { recursive: true });
});

test('prawdziwy katalog knowledge/ wczytuje się bez błędów', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  const r = await seedKnowledge(store, KNOWLEDGE_DIR);
  assert.ok(r.added.length >= 3);
  assert.ok(store.state.kb.some((d) => d.title.startsWith('ICT – pojęcia') && d.tags.includes('trading')));
});
