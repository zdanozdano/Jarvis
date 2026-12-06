// Start serwera Jarvisa: API panelu, bot Telegram, harmonogram.

import express from 'express';
import { timingSafeEqual, createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { brainEnabled } from './brain.js';
import { createBot } from './bot.js';
import { startScheduler } from './scheduler.js';
import { handle, openTasks, upcoming, expensesView, moneyStats } from './jarvis.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const PASSWORD = (process.env.JARVIS_PASSWORD || '').trim(); // trim: spacje przy wklejaniu w Renderze
const startedAt = Date.now();

const store = Store.fromEnv();
await store.load();
console.log(`[store] dane: ${store.backendName}`);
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
const notify = tg ? tg.notify : async (text) => console.log('[notify]', text);
const stopScheduler = startScheduler(store, notify);

// Panel / API
const app = express();
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptime: Math.round((Date.now() - startedAt) / 1000),
    store: store.backendName,
    bot: Boolean(tg),
    owner: Boolean(store.state.owner),
    brain: brainEnabled(),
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
  const text = String(req.body?.text || '').slice(0, 2000);
  if (!text.trim()) return res.status(400).json({ error: 'Pusty tekst.' });
  res.json(await handle(text, store));
});

app.use(express.static(join(ROOT, 'web')));

const server = app.listen(PORT, () => console.log(`[http] Jarvis na http://localhost:${PORT}`));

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
  clearInterval(keepAlive);
  server.close();
  await Promise.allSettled([tg?.stop(), store.flush()]);
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
