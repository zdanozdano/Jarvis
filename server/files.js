// Załączniki w rozmowie: zdjęcia i pliki, które szef wrzuca Jarvisowi.
// - Jarvis je widzi (zdjęcia i PDF-y idą do Claude jako obraz/dokument, pliki tekstowe jako tekst).
// - Przy zleceniu dla Claude Code dostają tajny link do pobrania (bez hasła, trudny do zgadnięcia, wygasa).
// Treść trzymana w kawałkach (dokumenty magazynu), opis w state.files.

import { randomBytes } from 'node:crypto';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const CHUNK = 600 * 1024; // znaki base64 na jeden zapis (bezpiecznie dla Upstash)
const KEEP_DAYS = 30;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;

const IMAGE = /^image\/(jpeg|png|gif|webp)$/;
const TEXTLIKE = /^(text\/|application\/(json|xml|javascript|x-javascript|typescript|x-sh|sql|csv|x-yaml|yaml))/;
const TEXT_EXT = /\.(txt|md|csv|json|js|mjs|ts|tsx|jsx|html|htm|css|scss|xml|yml|yaml|sql|py|sh|env\.example|ini|toml|log)$/i;

export const fileKind = (f) => (IMAGE.test(f.mime) ? 'image' : f.mime === 'application/pdf' ? 'pdf' : TEXTLIKE.test(f.mime) || TEXT_EXT.test(f.name) ? 'text' : 'other');

const list = (state) => (state.files ||= []);
const safeName = (n) => String(n || 'plik').replace(/[/\\?%*:|"<>\u0000-\u001f]/g, '_').slice(0, 120) || 'plik';

export function publicUrl(file, base = process.env.RENDER_EXTERNAL_URL || 'https://jarvis-6goh.onrender.com') {
  return `${base.replace(/\/$/, '')}/f/${file.id}/${file.token}/${encodeURIComponent(file.name)}`;
}

/** Zapisuje plik (base64). Zwraca opis pliku. */
export async function saveFile(store, { name, mime, data }, now = new Date()) {
  const b64 = String(data || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!b64) throw new Error('Pusty plik.');
  const size = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (size > MAX_FILE_BYTES) throw new Error(`Plik jest za duży (max ${MAX_FILE_BYTES / 1024 / 1024} MB).`);
  const chunks = [];
  for (let i = 0; i < b64.length; i += CHUNK) {
    const id = store.newId();
    await store.setDoc(id, { blob: b64.slice(i, i + CHUNK) });
    chunks.push(id);
  }
  const file = {
    id: store.newId(),
    name: safeName(name),
    mime: String(mime || 'application/octet-stream').toLowerCase().slice(0, 100),
    size,
    token: randomBytes(18).toString('base64url'),
    chunks,
    at: now.toISOString(),
  };
  list(store.state).push(file);
  await prune(store, now);
  store.save();
  return file;
}

export const findFile = (state, id) => list(state).find((f) => f.id === Number(id)) || null;

/** Treść pliku jako base64. */
export async function readFileB64(store, file) {
  const parts = await Promise.all(file.chunks.map((id) => store.getDoc(id)));
  if (parts.some((p) => !p?.blob)) throw new Error(`Plik ${file.name} jest niekompletny.`);
  return parts.map((p) => p.blob).join('');
}

export async function deleteFile(store, file) {
  await Promise.all(file.chunks.map((id) => store.delDoc(id).catch(() => {})));
  store.state.files = list(store.state).filter((f) => f.id !== file.id);
}

/** Usuwa stare pliki (30 dni) i najstarsze, gdy razem jest ich za dużo. */
async function prune(store, now) {
  const cutoff = now.getTime() - KEEP_DAYS * 864e5;
  for (const f of list(store.state).slice()) if (new Date(f.at).getTime() < cutoff) await deleteFile(store, f);
  let total = list(store.state).reduce((s, f) => s + f.size, 0);
  while (total > MAX_TOTAL_BYTES && list(store.state).length > 1) {
    const old = list(store.state)[0];
    total -= old.size;
    await deleteFile(store, old);
  }
}

export const fileLabel = (f) => `[załącznik id=${f.id}: ${f.name} (${f.mime}, ${Math.max(1, Math.round(f.size / 1024))} KB)]`;

/** Bloki treści dla Claude: obraz / PDF / tekst; inne typy tylko jako opis. */
export async function contentBlocks(store, files) {
  const blocks = [];
  for (const f of files) {
    const kind = fileKind(f);
    try {
      if (kind === 'image' && f.size <= 5 * 1024 * 1024) {
        blocks.push({ type: 'text', text: fileLabel(f) });
        blocks.push({ type: 'image', source: { type: 'base64', media_type: f.mime, data: await readFileB64(store, f) } });
      } else if (kind === 'pdf') {
        blocks.push({ type: 'text', text: fileLabel(f) });
        blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await readFileB64(store, f) }, title: f.name });
      } else if (kind === 'text') {
        const text = Buffer.from(await readFileB64(store, f), 'base64').toString('utf8');
        blocks.push({ type: 'text', text: `${fileLabel(f)}\n<<<\n${text.slice(0, 80000)}${text.length > 80000 ? '\n…(ucięte)' : ''}\n>>>` });
      } else {
        blocks.push({ type: 'text', text: `${fileLabel(f)} – tego typu pliku nie umiesz otworzyć; możesz go przekazać do Claude Code.` });
      }
    } catch (e) {
      blocks.push({ type: 'text', text: `${fileLabel(f)} – nie udało się wczytać: ${e.message}` });
    }
  }
  return blocks;
}
