import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import { handle } from '../server/jarvis.js';
import { tick } from '../server/scheduler.js';

const NOW = new Date(2026, 11, 5, 10, 0);
const plus = (min) => new Date(NOW.getTime() + min * 60000);

async function freshStore() {
  const store = new Store(new MemoryBackend());
  await store.load();
  return store;
}

test('zadania: dodaj, lista, zrobione', async () => {
  const store = await freshStore();
  await handle('zadanie: A', store, NOW, { useBrain: false });
  await handle('zadanie: B', store, NOW, { useBrain: false });
  assert.match((await handle('/zadania', store, NOW, { useBrain: false })).reply, /1\. A\n2\. B/);
  assert.match((await handle('/zrobione 2', store, NOW, { useBrain: false })).reply, /Zrobione: B/);
  assert.match((await handle('/zadania', store, NOW, { useBrain: false })).reply, /1\. A$/);
  assert.match((await handle('/zrobione 5', store, NOW, { useBrain: false })).reply, /Podaj numer/);
});

test('wydatki: suma tygodnia i kategorie', async () => {
  const store = await freshStore();
  await handle('wydatek 45 zł obiad', store, NOW, { useBrain: false });
  await handle('wydatek 100 paliwo firma', store, NOW, { useBrain: false });
  const r = (await handle('/wydatki', store, NOW, { useBrain: false })).reply;
  assert.match(r, /Ten tydzień: 145,00 zł/);
  assert.match(r, /firmowe: 100,00 zł/);
  assert.match(r, /transport: 100,00 zł/);
});

test('harmonogram: przypomnienie, spotkanie, briefing', async () => {
  const store = await freshStore();
  store.state.settings.summaryEnabled = false;
  await handle('przypomnij za 20 min zadzwoń do mamy', store, NOW, { useBrain: false });
  await handle('spotkanie o 11:00 call', store, NOW, { useBrain: false });
  store.state.meta.lastBriefing = '2026-12-05';

  const sent = [];
  const notify = async (t) => sent.push(t);

  assert.deepEqual(await tick(store, notify, plus(5)), []);
  await tick(store, notify, plus(46)); // 10:46 → spotkanie za 14 min + przypomnienie (po czasie)
  assert.equal(sent.length, 2);
  assert.match(sent[0], /Przypomnienie: zadzwoń do mamy/);
  assert.match(sent[1], /Za 14 min \(11:00\): call/);
  assert.deepEqual(await tick(store, notify, plus(50)), []); // nic podwójnie

  // Następny dzień 7:31 → briefing
  const morning = new Date(2026, 11, 6, 7, 31);
  const b = await tick(store, notify, morning);
  assert.equal(b.length, 1);
  assert.match(b[0], /Dzień dobry/);
});

test('harmonogram: gdy wysyłka się nie uda, przypomnienie czeka', async () => {
  const store = await freshStore();
  store.state.settings.briefingEnabled = false;
  store.state.settings.summaryEnabled = false;
  await handle('przypomnij za 1 min test', store, NOW, { useBrain: false });
  const fail = async () => { throw new Error('offline'); };
  const origError = console.error;
  console.error = () => {};
  try {
    await tick(store, fail, plus(2));
  } finally {
    console.error = origError;
  }
  const sent = [];
  await tick(store, async (t) => sent.push(t), plus(3));
  assert.equal(sent.length, 1);
});

test('historia rozmowy zapisuje kanał i trzyma do 300 wiadomości', async () => {
  const { logChat, CHAT_LIMIT } = await import('../server/actions.js');
  const store = { state: { chat: [] }, save() {} };
  logChat(store, 'user', 'hej', new Date(), 'telegram');
  assert.equal(store.state.chat[0].via, 'telegram');
  for (let i = 0; i < CHAT_LIMIT + 20; i++) logChat(store, 'user', 'x' + i);
  assert.equal(store.state.chat.length, CHAT_LIMIT);
  assert.equal(store.state.chat.at(-1).via, 'web');
});

test('mocniejsze myślenie tylko po zgodzie szefa i tylko raz', async () => {
  const { takeDeepConsent } = await import('../server/jarvis.js');
  const now = new Date('2026-12-08T20:00:00Z');
  const store = { state: { pendingDeep: { level: 'high', reason: 'badanie', at: now.toISOString() } }, save() {} };
  assert.equal(takeDeepConsent(store, 'tak, przełącz', now), 'high');
  assert.equal(takeDeepConsent(store, 'tak', now), null); // zużyte
  store.state.pendingDeep = { level: 'max', at: now.toISOString() };
  assert.equal(takeDeepConsent(store, 'nie, zrób normalnie', now), null);
  store.state.pendingDeep = { level: 'max', at: now.toISOString() };
  assert.equal(takeDeepConsent(store, 'tak', new Date(now.getTime() + 31 * 60 * 1000)), null); // przeterminowane
});
