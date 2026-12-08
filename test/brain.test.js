import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import { runTool, think, _setClient, TOOLS } from '../server/brain.js';
import { handle } from '../server/jarvis.js';

const NOW = new Date(2026, 11, 6, 10, 0);

async function freshStore() {
  const store = new Store(new MemoryBackend());
  await store.load();
  return store;
}

test('narzędzia: zadania, kalendarz, pamięć, ustawienia', async () => {
  const store = await freshStore();
  assert.match(await runTool('add_task', { text: 'faktura' }, store, NOW), /id=\d+/);
  const id = store.state.tasks[0].id;
  assert.match(await runTool('list_tasks', {}, store, NOW), new RegExp(`id=${id}: faktura`));
  assert.match(await runTool('complete_task', { task_id: id }, store, NOW), /Zrobione/);
  await assert.rejects(() => runTool('complete_task', { task_id: 999 }, store, NOW));

  await runTool('add_event', { text: 'call', datetime: '2026-12-07T14:30' }, store, NOW);
  assert.equal(new Date(store.state.events[0].at).getHours(), 14);
  assert.match(await runTool('list_upcoming', { days: 2 }, store, NOW), /jutro 14:30 – spotkanie: call \(id=\d+\)/);
  await assert.rejects(() => runTool('add_reminder', { text: 'x', datetime: '2026-12-06T09:00' }, store, NOW), /minęła/);
  await assert.rejects(() => runTool('add_reminder', { text: 'x', datetime: 'jutro' }, store, NOW), /format/);

  await runTool('remember', { fact: 'Szef ma na imię Szymon' }, store, NOW);
  await runTool('remember', { fact: 'szef ma na imię szymon' }, store, NOW); // duplikat
  assert.equal(store.state.memory.length, 1);
  await runTool('forget', { memory_id: store.state.memory[0].id }, store, NOW);
  assert.equal(store.state.memory.length, 0);

  await runTool('update_settings', { briefingTime: '06:45' }, store, NOW);
  assert.equal(store.state.settings.briefingTime, '06:45');
  await assert.rejects(() => runTool('update_settings', { briefingTime: '6.45' }, store, NOW));

  await runTool('add_expense', { amount: 12.5, description: 'kawa' }, store, NOW);
  assert.equal(store.state.expenses[0].category, 'jedzenie');
});

test('schematy narzędzi są poprawne', () => {
  for (const t of TOOLS) {
    assert.equal(t.input_schema.type, 'object');
    assert.equal(t.input_schema.additionalProperties, false);
    for (const r of t.input_schema.required) assert.ok(r in t.input_schema.properties, `${t.name}.${r}`);
  }
});

test('pętla mózgu: wywołanie narzędzia, potem odpowiedź', async () => {
  const store = await freshStore();
  const calls = [];
  _setClient({
    beta: {
      messages: {
        create: async (req) => {
          calls.push(req);
          if (calls.length === 1) {
            return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'add_reminder', input: { text: 'zadzwonić do Ani', datetime: '2026-12-06T18:00' } }] };
          }
          return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Przypomnę o 18:00.' }] };
        },
      },
    },
  });
  const r = await handle('przypomnij mi wieczorem żeby zadzwonić do Ani koło 18', store, NOW, { useBrain: true });
  assert.equal(r.reply, 'Przypomnę o 18:00.');
  assert.equal(store.state.reminders.length, 1);
  assert.equal(calls.length, 2);
  // drugi request zawiera wynik narzędzia
  const last = calls[1].messages.at(-1);
  assert.equal(last.content[0].type, 'tool_result');
  // historia rozmowy zapisana
  assert.deepEqual(store.state.chat.map((m) => m.role), ['user', 'assistant']);
  // kontekst zawiera datę
  assert.match(calls[0].system[1].text, /2026-12-06 10:00/);
});

test('mózg niedostępny → czytelny komunikat, Jarvis działa dalej', async () => {
  const store = await freshStore();
  _setClient({ beta: { messages: { create: async () => { throw new Error('boom'); } } } });
  const orig = console.error; console.error = () => {};
  try {
    const r = await handle('jak się masz?', store, NOW, { useBrain: true });
    assert.match(r.reply, /nie odpowiada/);
  } finally { console.error = orig; }
  // reguły dalej działają
  const r2 = await handle('zadanie: test', store, NOW, { useBrain: true });
  assert.match(r2.reply, /Dodałem zadanie/);
});

test('baza wiedzy: zapis, wyszukiwanie, odczyt przez narzędzia', async () => {
  const store = await freshStore();
  await runTool('save_knowledge', { title: 'Prompt do postów na Instagram', type: 'prompt', content: 'Jesteś copywriterem. Pisz krótkie posty z hookiem w pierwszym zdaniu.', tags: ['instagram', 'social'] }, store, NOW);
  await runTool('save_knowledge', { title: 'Aplikacja wydatków', type: 'aplikacja', content: 'PWA do śledzenia wydatków, ciemny motyw.' }, store, NOW);
  const found = await runTool('search_knowledge', { query: 'instagram post' }, store, NOW);
  assert.match(found.split('\n')[0], /Prompt do postów na Instagram/);
  const id = store.state.kb[0].id;
  assert.match(await runTool('read_knowledge', { id }, store, NOW), /hookiem/);
  assert.match(await runTool('search_knowledge', { query: 'zupełnie inne' }, store, NOW), /Nic nie znaleziono/);
});

test('mózg wysyła wyszukiwarkę, a gdy API jej nie przyjmie – działa bez niej', async () => {
  const store = await freshStore();
  const Anthropic = (await import('@anthropic-ai/sdk')).default;
  const reqs = [];
  _setClient({
    beta: {
      messages: {
        create: async (req) => {
          reqs.push(req);
          if (req.tools.some((t) => t.name === 'web_search')) throw new Anthropic.BadRequestError(400, { error: { message: 'web_search is not enabled' } }, 'web_search is not enabled', new Headers());
          return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
        },
      },
    },
  });
  store.state.chat.push({ role: 'user', text: 'szukaj', at: new Date().toISOString() });
  const r = await think(store);
  assert.equal(r.reply, 'ok');
  assert.ok(reqs[0].tools.some((t) => t.name === 'web_search'));
  assert.ok(!reqs[1].tools.some((t) => t.name === 'web_search'));
});
