import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, parseExpenseFile, importExpenses } from '../server/importer.js';
import { Store, MemoryBackend } from '../server/store.js';
import { addDoc, searchDocs, updateDoc, deleteDoc, getDoc } from '../server/knowledge.js';

test('CSV ze średnikami i cudzysłowami', () => {
  const rows = parseCSV('Data;Kwota;Opis\n05.12.2026;"45,50";"Obiad; z Anią"\n06.12.2026;-120,00;Orlen paliwo\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].opis, 'Obiad; z Anią');
});

test('wydatki z CSV i JSON + duplikaty', async () => {
  const csv = parseExpenseFile('Data;Kwota;Opis\n05.12.2026;45,50;Obiad\n06.12.2026;-1 200,00 zł;Orlen paliwo\nzły;;\n');
  assert.equal(csv.expenses.length, 2);
  assert.equal(csv.skipped, 1);
  assert.equal(csv.expenses[1].amount, 1200);
  assert.equal(csv.expenses[1].category, 'transport');
  assert.equal(new Date(csv.expenses[0].at).getDate(), 5);

  const json = parseExpenseFile(JSON.stringify([{ name: 'Netflix', amount: 39.99, date: '2026-12-01', category: 'rozrywka' }]));
  assert.equal(json.expenses[0].category, 'rozrywka');

  const store = new Store(new MemoryBackend());
  await store.load();
  assert.deepEqual(importExpenses(store, csv.expenses), { added: 2, duplicates: 0 });
  assert.deepEqual(importExpenses(store, csv.expenses), { added: 0, duplicates: 2 });
});

test('baza wiedzy: edycja i usuwanie', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  const d = await addDoc(store, { title: 'Skill: raport', content: 'name: raport\nRobi raport tygodniowy.' });
  assert.equal(d.type, 'skill');
  await updateDoc(store, d.id, { content: 'Robi raport miesięczny.', tags: 'raport, firma' });
  assert.equal((await getDoc(store, d.id)).content, 'Robi raport miesięczny.');
  assert.deepEqual(store.state.kb[0].tags, ['raport', 'firma']);
  assert.equal((await searchDocs(store, 'miesięczny'))[0].entry.id, d.id);
  await deleteDoc(store, d.id);
  assert.equal(store.state.kb.length, 0);
  assert.equal(await getDoc(store, d.id), null);
});
