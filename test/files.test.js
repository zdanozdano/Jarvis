import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import * as Files from '../server/files.js';
import { _setClient, runTool } from '../server/brain.js';
import { handle } from '../server/jarvis.js';
import { buildPayload } from '../server/claude-code.js';

const NOW = new Date(2026, 11, 9, 13, 0);
const fresh = async () => { const s = new Store(new MemoryBackend()); await s.load(); return s; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('zapis i odczyt pliku w kawałkach, tajny link', async () => {
  const store = await fresh();
  const big = Buffer.alloc(1_500_000, 7);
  const f = await Files.saveFile(store, { name: 'dane/../x.bin', mime: 'application/octet-stream', data: big.toString('base64') }, NOW);
  assert.ok(f.chunks.length >= 3);
  assert.equal(f.name, 'dane_.._x.bin');
  assert.equal(f.size, big.length);
  assert.deepEqual(Buffer.from(await Files.readFileB64(store, f), 'base64'), big);
  assert.match(Files.publicUrl(f, 'https://j.example'), new RegExp(`^https://j\\.example/f/${f.id}/[\\w-]{24}/dane_.._x.bin$`));
  await assert.rejects(() => Files.saveFile(store, { name: 'a', data: '' }));
});

test('zdjęcie idzie do mózgu jako obraz, a zlecenie dla Claude Code dostaje link', async () => {
  const store = await fresh();
  const f = await Files.saveFile(store, { name: 'makieta.png', mime: 'image/png', data: PNG.toString('base64') }, NOW);
  const calls = [];
  _setClient({ beta: { messages: { create: async (req) => {
    calls.push(req);
    if (calls.length === 1) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'propose_claude_code_task', input: { repo: 'webifi', task: 'Zrób stronę jak na makiecie (biały kafelek).', files: [f.id, 999] } }] };
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Wysłać do Claude Code? (tak/nie)' }] };
  } } } });
  process.env.CLAUDE_ROUTINE_URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_x/fire';
  process.env.CLAUDE_ROUTINE_TOKEN = 't';
  await handle('zrób taką stronę', store, NOW, { useBrain: true, files: [f.id, 12345] });
  const userMsg = calls[0].messages[0];
  assert.ok(Array.isArray(userMsg.content));
  assert.equal(userMsg.content.find((b) => b.type === 'image').source.media_type, 'image/png');
  assert.deepEqual(store.state.chat[0].files, [f.id]);
  assert.deepEqual(store.state.pendingDelegation.files, [f.id]);
  const payload = buildPayload({ repo: 'webifi', task: 'x', files: [{ name: 'makieta.png', mime: 'image/png', size: 70, url: Files.publicUrl(f) }] });
  assert.match(payload, /Załączniki od szefa/);
  assert.match(payload, /\/f\/\d+\/[\w-]+\/makieta\.png/);
  delete process.env.CLAUDE_ROUTINE_URL; delete process.env.CLAUDE_ROUTINE_TOKEN;
});

test('sam załącznik bez tekstu też trafia do mózgu', async () => {
  const store = await fresh();
  const f = await Files.saveFile(store, { name: 'notatka.txt', mime: 'text/plain', data: Buffer.from('lista zakupów: mleko').toString('base64') }, NOW);
  let req;
  _setClient({ beta: { messages: { create: async (r) => { req = r; return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Widzę listę.' }] }; } } } });
  const r = await handle('', store, NOW, { useBrain: true, files: [f.id] });
  assert.equal(r.reply, 'Widzę listę.');
  assert.match(JSON.stringify(req.messages.at(-1).content), /lista zakupów: mleko/);
});
