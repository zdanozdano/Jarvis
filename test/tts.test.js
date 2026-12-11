import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as TTS from '../server/tts.js';

test('ElevenLabs: zapytanie, domyślny i wybrany głos, błędy po polsku', async () => {
  process.env.ELEVENLABS_API_KEY = 'k';
  const calls = [];
  TTS._setFetch(async (url, opt) => {
    calls.push({ url, opt });
    if (url.includes('bad')) return new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'You exceeded your quota of credits' } }), { status: 401 });
    return new Response(Buffer.from('ID3mp3'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  });
  const r = await TTS.synthesize({ settings: {} }, 'Dzień dobry');
  assert.equal(r.audio.toString(), 'ID3mp3');
  assert.match(calls[0].url, new RegExp(`/text-to-speech/${TTS.DEFAULT_VOICE}\\?`));
  const body = JSON.parse(calls[0].opt.body);
  assert.equal(body.model_id, 'eleven_flash_v2_5');
  assert.equal(body.language_code, 'pl');
  assert.equal(calls[0].opt.headers['xi-api-key'], 'k');
  await assert.rejects(() => TTS.synthesize({ settings: { voiceId: 'bad' } }, 'x'), /kredyty ElevenLabs/);
  await assert.rejects(() => TTS.synthesize({ settings: {} }, ' '), /Pusty/);
  delete process.env.ELEVENLABS_API_KEY;
  assert.equal(TTS.ttsEnabled(), false);
});
