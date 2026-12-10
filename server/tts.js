// Głos Jarvisa z ElevenLabs (zamiast głosu przeglądarki).
// Zmienne w Renderze:
//   ELEVENLABS_API_KEY  – klucz API (sekret)
//   ELEVENLABS_VOICE_ID – wybrany głos (domyślnie „Daniel” – brytyjski, spokojny, jak Jarvis)
//   ELEVENLABS_MODEL    – domyślnie eleven_flash_v2_5 (szybki, tani, mówi po polsku)
// Głos można też zmienić w panelu (zakładka Kredyty) – zapisuje się w state.settings.voiceId.

const BASE = 'https://api.elevenlabs.io/v1';
export const DEFAULT_VOICE = 'onwK4e9ZLuTAKqWW03F9'; // Daniel
const MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5';
// Klucz: z Rendera (ELEVENLABS_API_KEY) albo wklejony w panelu (zapisany w magazynie, nigdy nie wysyłany do przeglądarki)
let panelKey = '';
export const setPanelKey = (k) => { panelKey = String(k || '').trim(); };
const KEY = () => (process.env.ELEVENLABS_API_KEY || '').trim() || panelKey;

let fetchImpl = (...a) => fetch(...a);
export const _setFetch = (f) => (fetchImpl = f);

export const ttsEnabled = () => Boolean(KEY());
export const voiceFor = (state) => state.settings?.voiceId || process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE;

function apiError(status, body) {
  const detail = body?.detail?.message || body?.detail?.status || (typeof body?.detail === 'string' ? body.detail : '');
  if (status === 401) return Object.assign(new Error(/quota|credits/i.test(detail) ? 'Skończyły się kredyty ElevenLabs w tym miesiącu.' : 'ElevenLabs odrzucił klucz (sprawdź ELEVENLABS_API_KEY i uprawnienia klucza).'), { status });
  if (status === 429) return Object.assign(new Error('ElevenLabs: za dużo zapytań naraz – chwilę poczekaj.'), { status });
  return Object.assign(new Error(`ElevenLabs nie odpowiedział (${status}${detail ? `: ${detail}` : ''}).`), { status });
}

/** Zamienia tekst na mowę. Zwraca { audio: Buffer, type }. */
export async function synthesize(state, text) {
  if (!ttsEnabled()) throw new Error('Brak klucza ElevenLabs.');
  const t = String(text || '').trim().slice(0, 1000);
  if (!t) throw new Error('Pusty tekst.');
  const model = MODEL();
  const res = await fetchImpl(`${BASE}/text-to-speech/${encodeURIComponent(voiceFor(state))}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text: t,
      model_id: model,
      ...(/flash|turbo/.test(model) ? { language_code: 'pl' } : {}),
      voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true },
    }),
  });
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { /* nie JSON */ }
    throw apiError(res.status, body);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || 'audio/mpeg' };
}

/** Sprawdza klucz przed zapisaniem (pobranie danych konta). */
export async function checkKey(key) {
  const k = String(key || '').trim();
  if (!/^[A-Za-z0-9_\-]{20,120}$/.test(k)) throw new Error('To nie wygląda na klucz ElevenLabs.');
  const res = await fetchImpl(`${BASE}/voices`, { headers: { 'xi-api-key': k } });
  if (!res.ok) throw apiError(res.status, await res.json().catch(() => null));
  return k;
}

/** Lista głosów z konta (gotowe + własne). */
export async function listVoices() {
  if (!ttsEnabled()) return [];
  const res = await fetchImpl(`${BASE}/voices`, { headers: { 'xi-api-key': KEY() } });
  if (!res.ok) throw apiError(res.status, await res.json().catch(() => null));
  const { voices = [] } = await res.json();
  return voices.map((v) => ({
    id: v.voice_id,
    name: v.name,
    desc: [v.labels?.gender, v.labels?.accent, v.labels?.age, v.labels?.description || v.labels?.descriptive].filter(Boolean).join(', '),
    preview: v.preview_url || null,
  }));
}

/** Ile znaków/kredytów zostało w tym miesiącu. */
export async function ttsUsage() {
  if (!ttsEnabled()) return null;
  const res = await fetchImpl(`${BASE}/user/subscription`, { headers: { 'xi-api-key': KEY() } });
  if (!res.ok) return { error: apiError(res.status, await res.json().catch(() => null)).message };
  const s = await res.json();
  return {
    tier: s.tier,
    used: s.character_count,
    limit: s.character_limit,
    resetAt: s.next_character_count_reset_unix ? new Date(s.next_character_count_reset_unix * 1000).toISOString() : null,
  };
}
