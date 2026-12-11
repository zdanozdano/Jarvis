import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import { handle } from '../server/jarvis.js';
import { runTool } from '../server/brain.js';
import { _setFetch, fireRoutine } from '../server/claude-code.js';

process.env.CLAUDE_ROUTINE_URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_x/fire';
process.env.CLAUDE_ROUTINE_TOKEN = 'tok';

function fake(status = 200) {
  const calls = [];
  _setFetch(async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: status < 400, status, json: async () => ({ type: 'routine_fire', claude_code_session_id: 'session_1', claude_code_session_url: 'https://claude.ai/code/session_1' }) };
  });
  return calls;
}

test('fireRoutine wysyła poprawne nagłówki i tekst zlecenia', async () => {
  const calls = fake();
  const r = await fireRoutine({ repo: 'ovb', task: 'Zrób stronę' });
  assert.equal(r.url, 'https://claude.ai/code/session_1');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].opts.headers['anthropic-beta'], 'experimental-cc-routine-2026-04-01');
  assert.match(calls[0].body.text, /Repozytorium: ovb/);
  assert.match(calls[0].body.text, /Zrób stronę/);
});

test('zlecenie idzie tylko po „tak” szefa', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  const calls = fake();
  await runTool('propose_claude_code_task', { repo: 'ovb', task: 'Formularz rekrutacyjny' }, store, new Date());
  assert.equal(calls.length, 0); // propozycja niczego nie wysyła
  const r = await handle('tak, wysyłaj', store, new Date(), { useBrain: true });
  assert.equal(calls.length, 1);
  assert.match(r.reply, /claude\.ai\/code\/session_1/);
  assert.equal(store.state.delegations.length, 1);
  assert.equal(store.state.pendingDelegation, undefined);
});

test('„nie” kasuje propozycję bez wysyłania', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  const calls = fake();
  await runTool('propose_claude_code_task', { repo: 'ovb', task: 'X' }, store, new Date());
  await handle('nie', store, new Date(), { useBrain: false });
  assert.equal(calls.length, 0);
});

test('zły token daje czytelny błąd', async () => {
  fake(401);
  await assert.rejects(fireRoutine({ repo: 'a', task: 'b' }), /token/);
});

test('propozycja wygasa po każdej innej wiadomości', async () => {
  const store = new Store(new MemoryBackend());
  await store.load();
  const calls = fake();
  await runTool('propose_claude_code_task', { repo: 'ovb', task: 'X' }, store, new Date());
  await handle('wydatek 10 zł kawa', store, new Date(), { useBrain: false });
  assert.equal(store.state.pendingDelegation, undefined);
  await handle('tak', store, new Date(), { useBrain: false });
  assert.equal(calls.length, 0);
});
