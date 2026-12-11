// Start serwera Jarvisa: API panelu, bot Telegram, harmonogram.

import { creditsStatus, setBalance } from './usage.js';
import * as Push from './push.js';
import * as Files from './files.js';
import * as TTS from './tts.js';
import * as CRM from './crm.js';
import * as MAIL from './mail.js';
import express from 'express';
import { timingSafeEqual, createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import * as KB from './knowledge.js';
import { parseExpenseFile, importExpenses } from './importer.js';
import { deleteItem, addNote, forget, completeTask } from './actions.js';
import { brainEnabled } from './brain.js';
import { seedKnowledge, hideSeedOfDoc } from './seed.js';
import { startGithubSync, syncGithub, syncSummary, githubStatus, hideRepoOfDoc, unhideRepo } from './github.js';
import { createBot } from './bot.js';
import { startScheduler } from './scheduler.js';
import { handle, openTasks, upcoming, expensesView, moneyStats } from './jarvis.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const PASSWORD = (process.env.JARVIS_PASSWORD || '').trim(); // trim: spacje przy wklejaniu w Renderze
const startedAt = Date.now();

const store = Store.fromEnv();
await store.load();
// Saldo kredytów ustawione z Rendera (CREDITS_BALANCE_USD) – stosowane raz na każdą nową wartość
if (process.env.CREDITS_BALANCE_USD && store.state.credits?.source !== process.env.CREDITS_BALANCE_USD) {
  try {
    setBalance(store.state, process.env.CREDITS_BALANCE_USD.replace(',', '.'), new Date());
    store.state.credits.source = process.env.CREDITS_BALANCE_USD;
    store.save();
    console.log(`[kredyty] saldo ustawione: ${store.state.credits.balanceUsd} $`);
  } catch (e) { console.error('[kredyty]', e.message); }
}
console.log(`[store] dane: ${store.backendName}`);
TTS.setPanelKey(store.state.secrets?.elevenlabs);
try {
  const seeded = await seedKnowledge(store);
  const n = seeded.added.length + seeded.updated.length + seeded.removed.length;
  if (n) console.log(`[wiedza] wbudowana: nowe ${seeded.added.length}, zaktualizowane ${seeded.updated.length}, usunięte ${seeded.removed.length}`);
} catch (e) {
  console.error('[wiedza] nie udało się wczytać plików z knowledge/:', e.message);
}
if (store.backendName === 'file' && process.env.RENDER) {
  console.warn('[store] UWAGA: brak zmiennych Upstash – dane znikną przy restarcie!');
}

// Bot + harmonogram
let tg = null;
if (process.env.TELEGRAM_BOT_TOKEN) {
  tg = createBot(process.env.TELEGRAM_BOT_TOKEN, store);
  tg.start().catch((e) => console.error('[bot] nie wystartował:', e.message));
} else {
  console.warn('[bot] brak TELEGRAM_BOT_TOKEN – bot wyłączony');
}
// Powiadomienia: najpierw telefon (Web Push), gdy żadne urządzenie ich nie włączyło – Telegram.
const notify = async (text) => {
  if (Push.pushEnabled() && Push.subscriptionCount(store.state)) {
    try { return await Push.sendPush(store, text); } catch (e) { if (!tg) throw e; console.error('[push] zapasowo Telegram:', e.message); }
  }
  if (tg) return tg.notify(text);
  console.log('[notify]', text);
};
const stopScheduler = startScheduler(store, notify);
const stopGithub = startGithubSync(store);

// Panel / API
const app = express();
app.use('/api/files', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '8mb' })); // duże pliki do bazy wiedzy i importu

// Wersja aplikacji – telefon porównuje ją i sam się odświeża po wdrożeniu
const VERSION = (process.env.RENDER_GIT_COMMIT || String(Date.now())).slice(0, 12);
app.get('/api/version', (_req, res) => res.set('Cache-Control', 'no-store').json({ version: VERSION }));
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: VERSION,
    uptime: Math.round((Date.now() - startedAt) / 1000),
    store: store.backendName,
    bot: Boolean(tg),
    owner: Boolean(store.state.owner),
    brain: brainEnabled(),
    github: githubStatus(store.state).enabled,
    time: new Date().toString(),
  });
});

const hash = (s) => createHash('sha256').update(s).digest();
function auth(req, res, next) {
  if (!PASSWORD) return res.status(503).json({ error: 'Ustaw JARVIS_PASSWORD, żeby włączyć panel.' });
  let given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  // Panel koduje hasło (polskie znaki nie mogą iść w nagłówku wprost)
  try { given = decodeURIComponent(given); } catch { /* zostaw jak jest */ }
  if (given && timingSafeEqual(hash(given), hash(PASSWORD))) return next();
  res.status(401).json({ error: 'Złe hasło.' });
}

app.get('/api/state', auth, (_req, res) => {
  const s = store.state;
  const now = new Date();
  res.json({
    owner: s.owner ? { name: s.owner.name } : null,
    brain: brainEnabled(),
    memoryCount: (s.memory || []).length,
    pushDevices: Push.devices(s).map((d) => d.device),
    tts: TTS.ttsEnabled(),
    kbCount: (s.kb || []).length,
    tasks: openTasks(s),
    upcoming: upcoming(s, now, { days: 7 }).map((i) => ({ at: i.at.toISOString(), kind: i.kind, text: i.label })),
    expenses: s.expenses.slice(-20).reverse(),
    expensesSummary: expensesView(s, now),
    money: moneyStats(s, now),
    doneToday: s.tasks.filter((t) => t.doneAt && new Date(t.doneAt).toDateString() === now.toDateString()).length,
    notes: s.notes.slice(-20).reverse(),
    settings: s.settings,
  });
});

app.post('/api/command', auth, async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 4000);
  if (!text.trim() && !req.body?.files?.length) return res.status(400).json({ error: 'Pusty tekst.' });
  const via = req.body?.via === 'voice' ? 'voice' : 'web';
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  res.json(await handle(text, store, new Date(), { via, files }));
});

// ---------- Podstrony panelu ----------

app.get('/api/expenses', auth, (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : null;
  const list = store.state.expenses
    .filter((e) => {
      if (!month) return true;
      const d = new Date(e.at);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === month;
    })
    .slice()
    .sort((a, b) => b.at.localeCompare(a.at));
  const months = [...new Set(store.state.expenses.map((e) => {
    const d = new Date(e.at);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }))].sort().reverse();
  res.json({ expenses: list, months });
});

app.post('/api/import/expenses', auth, (req, res) => {
  try {
    const { expenses, skipped } = parseExpenseFile(String(req.body?.text || ''));
    const r = importExpenses(store, expenses);
    res.json({ ...r, skipped, found: expenses.length });
  } catch (e) {
    res.status(400).json({ error: `Nie udało się odczytać pliku: ${e.message}` });
  }
});

app.get('/api/tasks', auth, (_req, res) => {
  const t = store.state.tasks;
  res.json({
    open: t.filter((x) => x.status !== 'done'),
    done: t.filter((x) => x.status === 'done').sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 100),
  });
});

app.post('/api/tasks/:id/done', auth, (req, res) => {
  const t = completeTask(store, req.params.id);
  t ? res.json(t) : res.status(404).json({ error: 'Nie ma takiego otwartego zadania.' });
});

app.get('/api/push', auth, (_req, res) => res.json({ enabled: Push.pushEnabled(), publicKey: Push.publicKey(), devices: Push.devices(store.state), telegram: Boolean(tg), settings: store.state.settings }));
app.post('/api/push/subscribe', auth, (req, res) => {
  try {
    Push.addSubscription(store.state, req.body?.subscription, { ua: req.get('user-agent') || '' });
    store.save();
    res.json({ ok: true, devices: Push.devices(store.state) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/push/unsubscribe', auth, (req, res) => {
  if (Push.removeSubscription(store.state, String(req.body?.endpoint || ''))) store.save();
  res.json({ ok: true, devices: Push.devices(store.state) });
});
app.post('/api/push/test', auth, async (_req, res) => {
  try {
    const n = await Push.sendPush(store, '🔔 Jarvis\nPowiadomienia działają. Tak dostaniesz poranny plan, podsumowanie dnia i przypomnienia.');
    res.json({ ok: true, sent: n });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
// Głos ElevenLabs
app.post('/api/tts', auth, async (req, res) => {
  try {
    const { audio, type } = await TTS.synthesize(store.state, req.body?.text);
    res.set({ 'Content-Type': type, 'Cache-Control': 'no-store' }).send(audio);
  } catch (e) {
    console.error('[tts]', e.message);
    res.status(e.status === 401 ? 402 : 502).json({ error: e.message });
  }
});
app.get('/api/voice', auth, async (_req, res) => {
  const out = { enabled: TTS.ttsEnabled(), voiceId: TTS.voiceFor(store.state), voices: [], usage: null };
  if (out.enabled) {
    const [voices, usage] = await Promise.allSettled([TTS.listVoices(), TTS.ttsUsage()]);
    out.voices = voices.status === 'fulfilled' ? voices.value : [];
    out.usage = usage.status === 'fulfilled' ? usage.value : null;
    if (voices.status === 'rejected') out.error = voices.reason.message;
  }
  res.json(out);
});
// Klucz ElevenLabs wklejony w panelu (gdy nie ma go w Renderze)
app.post('/api/voice/key', auth, async (req, res) => {
  try {
    const k = await TTS.checkKey(req.body?.key);
    store.state.secrets = { ...(store.state.secrets || {}), elevenlabs: k };
    TTS.setPanelKey(k);
    store.save();
    console.log('[tts] klucz ElevenLabs zapisany z panelu');
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/voice', auth, (req, res) => {
  const id = String(req.body?.voiceId || '').trim();
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Zły identyfikator głosu.' });
  store.state.settings.voiceId = id;
  store.save();
  res.json({ ok: true, voiceId: id });
});
// ---------- Klienci: CRM w pamięci, poczta, płatności ----------
const klienci = () => ({
  crm: CRM.sourcesView(store.state),
  mail: MAIL.mailView(store.state),
  payments: MAIL.paymentsView(store.state, new Date()),
  outbox: MAIL.outboxView(store.state),
});
const guard = (fn) => async (req, res) => {
  try { res.json({ ...(await fn(req)), ...klienci() }); } catch (e) { res.status(400).json({ error: e.message }); }
};
app.get('/api/klienci', auth, (_req, res) => res.json(klienci()));
app.post('/api/crm/import', auth, guard(async (req) => {
  const f = Files.findFile(store.state, req.body?.fileId);
  if (!f) throw new Error('Nie ma tego pliku – wgraj go jeszcze raz.');
  const text = Buffer.from(await Files.readFileB64(store, f), 'base64').toString('utf8');
  const src = await CRM.importText(store, { name: req.body?.name, text, filename: f.name }, new Date());
  console.log(`[crm] wgrano ${src.name}: ${src.counts.firmy} firm, ${src.counts.telefony} tel.`);
  return { done: `Wgrane: ${src.name} – ${src.counts.firmy} firm/kontaktów, ${src.counts.telefony} telefonów.` };
}));
app.post('/api/crm/supabase', auth, guard(async (req) => {
  const src = await CRM.connectSupabase(store, req.body || {}, new Date());
  console.log(`[crm] podłączono Supabase ${src.name}: ${src.counts.firmy} firm`);
  return { done: `Podłączone: ${src.name} – ${src.counts.firmy} firm/kontaktów, ${src.counts.telefony} telefonów. Odświeżam co 30 min.` };
}));
app.post('/api/crm/:id/sync', auth, guard(async (req) => ({ done: (await CRM.syncLive(store, new Date(), { only: Number(req.params.id) })).join('\n') || 'To źródło to wgrany plik – wgraj nowszą kopię.' })));
app.delete('/api/crm/:id', auth, guard(async (req) => {
  if (!(await CRM.removeSource(store, req.params.id))) throw new Error('Nie ma takiego źródła.');
  return { done: 'Usunięte.' };
}));
app.post('/api/mail', auth, guard(async (req) => {
  const b = req.body || {};
  MAIL.saveMailSettings(store, { apiKey: b.apiKey, fromEmail: b.fromEmail, fromName: b.fromName, signature: b.signature, autoReminders: b.autoReminders });
  return { done: 'Zapisane.' };
}));
app.post('/api/mail/test', auth, guard(async () => {
  const m = MAIL.mailSettings(store.state);
  const d = MAIL.draftEmail(store, { to: m.fromEmail, subject: 'Test poczty Jarvisa', body: 'Cześć!\n\nTo test – jeśli widzisz tę wiadomość, Jarvis może wysyłać maile do Twoich klientów.' });
  await MAIL.sendEmail(store, d.id);
  return { done: `Test wysłany na ${m.fromEmail}.` };
}));
app.post('/api/payments', auth, guard(async (req) => {
  const p = MAIL.addPayment(store, req.body || {}, new Date());
  return { done: `Dodana płatność: ${p.client}.` };
}));
app.post('/api/payments/:id/paid', auth, guard(async (req) => { MAIL.markPaid(store, req.params.id); return { done: 'Zapłacone.' }; }));
app.post('/api/payments/:id/remind', auth, guard(async (req) => {
  const p = (store.state.payments || []).find((x) => x.id === Number(req.params.id));
  if (!p) throw new Error('Nie ma takiej płatności.');
  if (!p.email) throw new Error('Ten klient nie ma e-maila.');
  const now = new Date();
  const days = Math.round((now - new Date(`${p.due}T12:00:00`)) / 86400000);
  const t = MAIL.reminderText(store.state, p, days < 0 ? 'przed' : days === 0 ? 'termin' : days >= 7 ? 'po7' : 'po3');
  MAIL.draftEmail(store, { to: p.email, toName: p.client, subject: t.subject, body: t.body, kind: 'reminder', paymentId: p.id }, now);
  return { done: 'Przypomnienie czeka w skrzynce – kliknij „Wyślij”.' };
}));
app.delete('/api/payments/:id', auth, guard(async (req) => {
  if (!MAIL.removePayment(store, req.params.id)) throw new Error('Nie ma takiej płatności.');
  return { done: 'Usunięta.' };
}));
app.post('/api/outbox/:id/send', auth, guard(async (req) => { const m = await MAIL.sendEmail(store, req.params.id); return { done: `Wysłane do ${m.to}.` }; }));
app.post('/api/outbox/send-all', auth, guard(async () => ({ done: await MAIL.sendDrafts(store) })));
app.delete('/api/outbox/:id', auth, guard(async (req) => {
  if (!MAIL.deleteDraft(store, req.params.id)) throw new Error('Nie ma takiego szkicu.');
  return { done: 'Usunięte.' };
}));

app.get('/api/credits', auth, (_req, res) => res.json(creditsStatus(store.state, new Date())));
app.post('/api/credits', auth, (req, res) => {
  try {
    setBalance(store.state, String(req.body?.usd ?? '').replace(',', '.'), new Date());
    store.save();
    res.json(creditsStatus(store.state, new Date()));
  } catch (e) { res.status(400).json({ error: e.message }); }
});
const fileView = (f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, src: new URL(Files.publicUrl(f)).pathname });
app.get('/api/chat', auth, (_req, res) => res.json({
  chat: (store.state.chat || []).map((m) => (m.files ? { ...m, files: m.files.map((id) => Files.findFile(store.state, id)).filter(Boolean).map(fileView) } : m)),
}));
app.post('/api/files', auth, async (req, res) => {
  try {
    const f = await Files.saveFile(store, { name: req.body?.name, mime: req.body?.mime, data: req.body?.data });
    res.json(fileView(f));
  } catch (e) { res.status(400).json({ error: e.message }); }
});
// Błędy z telefonu (mikrofon, sieć, JS) – do logów, żeby dało się je naprawić bez zgadywania
app.post('/api/diag', auth, (req, res) => {
  const b = req.body || {};
  const ua = (req.get('user-agent') || '').replace(/^Mozilla\/5\.0 /, '').slice(0, 90);
  console.log(`[klient] ${String(b.kind).slice(0, 40)}: ${String(b.detail || '').slice(0, 300)} | ${String(b.page || '').slice(0, 40)}${b.standalone ? ' | z ikonki' : ''} | ${ua}`);
  res.json({ ok: true });
});
app.get('/api/notes', auth, (_req, res) => res.json({ notes: store.state.notes.slice().reverse() }));
app.post('/api/notes', auth, (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Pusta notatka.' });
  res.json(addNote(store, text.slice(0, 20000)));
});

app.get('/api/memory', auth, (_req, res) => res.json({ memory: (store.state.memory || []).slice().reverse() }));
app.delete('/api/memory/:id', auth, (req, res) => {
  const m = forget(store, req.params.id);
  m ? res.json({ ok: true }) : res.status(404).json({ error: 'Nie ma takiego faktu.' });
});

app.delete('/api/items/:id', auth, (req, res) => {
  const r = deleteItem(store, req.params.id);
  r ? res.json({ ok: true, kind: r.kind }) : res.status(404).json({ error: 'Nie ma takiej pozycji.' });
});

// ---------- Baza wiedzy ----------

app.get('/api/kb', auth, (_req, res) => res.json({ docs: (store.state.kb || []).slice().reverse(), types: KB.KB_TYPES }));
app.get('/api/kb/search', auth, async (req, res) => {
  const hits = await KB.searchDocs(store, String(req.query.q || ''), { limit: 30 });
  res.json({ results: hits.map((h) => ({ ...h.entry, snippet: h.snippet })) });
});
app.get('/api/kb/:id', auth, async (req, res) => {
  const doc = await KB.getDoc(store, req.params.id);
  doc ? res.json(doc) : res.status(404).json({ error: 'Nie ma takiego dokumentu.' });
});
app.post('/api/kb', auth, async (req, res) => {
  try {
    res.json(await KB.addDoc(store, req.body || {}));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.put('/api/kb/:id', auth, async (req, res) => {
  const d = await KB.updateDoc(store, req.params.id, req.body || {});
  d ? res.json(d) : res.status(404).json({ error: 'Nie ma takiego dokumentu.' });
});
app.delete('/api/kb/:id', auth, async (req, res) => {
  // projekt z GitHuba albo dokument wbudowany – zapamiętaj, żeby nie wrócił
  hideRepoOfDoc(store, req.params.id);
  hideSeedOfDoc(store, req.params.id);
  const d = await KB.deleteDoc(store, req.params.id);
  d ? res.json({ ok: true }) : res.status(404).json({ error: 'Nie ma takiego dokumentu.' });
});

// ---------- GitHub ----------

app.get('/api/github', auth, (_req, res) => res.json(githubStatus(store.state)));
app.post('/api/github/unhide', auth, async (req, res) => {
  unhideRepo(store, req.body?.repo || '');
  try { await syncGithub(store); } catch { /* błąd widać w statusie */ }
  res.json(githubStatus(store.state));
});
app.post('/api/github/sync', auth, async (req, res) => {
  try {
    const r = await syncGithub(store, { force: Boolean(req.body?.force) });
    res.json({ ...r, message: syncSummary(r), status: githubStatus(store.state) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Załączniki: tajny link (dla podglądu w rozmowie i dla Claude Code)
app.get('/f/:id/:token/:name', async (req, res) => {
  const f = Files.findFile(store.state, req.params.id);
  const ok = f && f.token.length === req.params.token.length && timingSafeEqual(Buffer.from(f.token), Buffer.from(req.params.token));
  if (!ok) return res.status(404).send('Nie ma takiego pliku.');
  try {
    const buf = Buffer.from(await Files.readFileB64(store, f), 'base64');
    res.set({
      'Content-Type': f.mime,
      'Content-Disposition': `${Files.fileKind(f) === 'image' || f.mime === 'application/pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    });
    res.send(buf);
  } catch (e) { res.status(500).send(e.message); }
});
app.use(express.static(join(ROOT, 'web'), { setHeaders: (res, path) => { if (/\.(html|js|css|webmanifest)$/.test(path)) res.set('Cache-Control', 'no-cache'); } }));

const server = app.listen(PORT, (err) => {
  if (err) {
    console.error(`[http] nie mogę wystartować na porcie ${PORT}:`, err.message);
    process.exit(1);
  }
  console.log(`[http] Jarvis na http://localhost:${PORT}`);
});

// Samobudzenie: darmowy Render usypia usługę po ~15 min bez ruchu z zewnątrz.
// Co 10 min pukamy na własny publiczny adres (RENDER_EXTERNAL_URL ustawia Render).
// Zapasowo budzi też GitHub Actions (.github/workflows/keepalive.yml) i UptimeRobot.
const selfUrl = process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL;
let keepAlive = null;
if (selfUrl) {
  const ping = () =>
    fetch(`${selfUrl.replace(/\/$/, '')}/api/health`, { signal: AbortSignal.timeout(15000) })
      .catch((e) => console.warn('[keepalive] brak odpowiedzi:', e.message));
  keepAlive = setInterval(ping, 10 * 60 * 1000);
  console.log(`[keepalive] co 10 min: ${selfUrl}/api/health`);
}

async function shutdown(sig) {
  console.log(`[jarvis] ${sig} – zamykam`);
  stopScheduler();
  stopGithub();
  clearInterval(keepAlive);
  server.close();
  await Promise.allSettled([tg?.stop(), store.flush()]);
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
