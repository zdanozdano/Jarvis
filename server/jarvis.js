// Logika Jarvisa wspólna dla bota Telegram i panelu WWW.
// Wejście: tekst od szefa. Wyjście: odpowiedź tekstowa (zwykły tekst, bez Markdown).

import { parse } from '../shared/parser.js';
import { brainEnabled, think, describeError } from './brain.js';
import { fireRoutine, logDelegation } from './claude-code.js';
import { logChat } from './actions.js';
import { findFile, publicUrl } from './files.js';
import { sendDrafts, drafts, SEND_REMINDERS } from './mail.js';

const pad = (n) => String(n).padStart(2, '0');
export const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

export function fmtWhen(d, now = new Date()) {
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const day = diff === 0 ? 'dziś' : diff === 1 ? 'jutro' : diff === 2 ? 'pojutrze' : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${day} ${fmtTime(d)}`;
}

export const money = (n) => `${n.toFixed(2).replace('.', ',')} zł`;

const sameDay = (a, b) => dayKey(a) === dayKey(b);

export function openTasks(state) {
  return state.tasks.filter((t) => t.status !== 'done');
}

export const HELP = [
  'Pisz do mnie normalnie – z mózgiem AI zrozumiem prawie wszystko. Szybkie skróty:',
  '• zadanie: kupić domenę',
  '• wydatek 45 zł obiad  (dopisz „biznes”, jeśli firmowy)',
  '• spotkanie jutro 14:30 call z dostawcą',
  '• przypomnij za 20 min zadzwoń do mamy',
  '• przypomnij w piątek o 9 faktura',
  '• notatka: pomysł na nazwę firmy',
  '',
  'Komendy:',
  '/dzis – plan na dziś',
  '/zadania – lista zadań',
  '/zrobione 2 – oznacz zadanie nr 2 jako zrobione',
  '/wydatki – wydatki z tygodnia i miesiąca',
  '/przypomnienia – zaplanowane przypomnienia',
  '/notatki – ostatnie notatki',
  '/briefing – poranny briefing teraz',
  '/pamiec – co Jarvis o Tobie wie',
  '/pomoc – ta lista',
].join('\n');

export function tasksView(state) {
  const open = openTasks(state);
  if (!open.length) return 'Brak otwartych zadań. 🎉';
  return ['📋 Zadania:', ...open.map((t, i) => `${i + 1}. ${t.text}`)].join('\n');
}

export function upcoming(state, now, { days = 0 } = {}) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days + 1);
  const events = state.events.filter((e) => new Date(e.at) >= new Date(now.getTime() - 60 * 60 * 1000) && new Date(e.at) < end);
  const reminders = state.reminders.filter((r) => !r.sent && new Date(r.at) < end);
  return [
    ...events.map((e) => ({ id: e.id, at: new Date(e.at), kind: 'event', label: e.text, text: `📅 ${e.text}` })),
    ...reminders.map((r) => ({ id: r.id, at: new Date(r.at), kind: 'reminder', label: r.text, text: `⏰ ${r.text}` })),
  ].sort((a, b) => a.at - b.at);
}

export function todayView(state, now = new Date()) {
  const items = upcoming(state, now).filter((i) => sameDay(i.at, now));
  const lines = [`🗓 Dziś, ${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`];
  lines.push(items.length ? items.map((i) => `${fmtTime(i.at)}  ${i.text}`).join('\n') : 'Nic zaplanowanego w kalendarzu.');
  const open = openTasks(state);
  if (open.length) lines.push('', `📋 Otwarte zadania: ${open.length}`, ...open.slice(0, 5).map((t, i) => `${i + 1}. ${t.text}`));
  return lines.join('\n');
}

export function expensesView(state, now = new Date()) {
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const week = state.expenses.filter((e) => new Date(e.at) >= weekStart);
  const month = state.expenses.filter((e) => new Date(e.at) >= monthStart);
  const sum = (arr) => arr.reduce((s, e) => s + e.amount, 0);
  const byCat = {};
  for (const e of month) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const business = sum(month.filter((e) => e.business));
  return [
    `💸 Ten tydzień: ${money(sum(week))}`,
    `💸 Ten miesiąc: ${money(sum(month))}${business ? ` (w tym firmowe: ${money(business)})` : ''}`,
    ...(cats.length ? ['', 'Kategorie (miesiąc):', ...cats.map(([c, v]) => `• ${c}: ${money(v)}`)] : []),
    ...(week.length ? ['', 'Ostatnie:', ...week.slice(-5).reverse().map((e) => `• ${money(e.amount)} – ${e.desc} (${e.category})`)] : []),
  ].join('\n');
}

/** Liczby do panelu: suma tygodnia, miesiąca i kategorie miesiąca. */
export function moneyStats(state, now = new Date()) {
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const month = state.expenses.filter((e) => new Date(e.at) >= monthStart);
  const byCategory = {};
  for (const e of month) byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
  return {
    week: state.expenses.filter((e) => new Date(e.at) >= weekStart).reduce((a, e) => a + e.amount, 0),
    month: month.reduce((a, e) => a + e.amount, 0),
    byCategory: Object.entries(byCategory).sort((a, b) => b[1] - a[1]).map(([category, amount]) => ({ category, amount })),
  };
}

export function briefing(state, now = new Date()) {
  const greeting = now.getHours() < 12 ? 'Dzień dobry, szefie! ☀️' : 'Cześć, szefie!';
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowItems = upcoming(state, tomorrow).filter((i) => sameDay(i.at, tomorrow));
  return [
    greeting,
    '',
    todayView(state, now),
    ...(tomorrowItems.length ? ['', `Jutro: ${tomorrowItems.length} ${tomorrowItems.length === 1 ? 'pozycja' : 'pozycje'} w kalendarzu.`] : []),
  ].join('\n');
}

export function eveningSummary(state, now = new Date()) {
  const done = state.tasks.filter((t) => t.doneAt && sameDay(new Date(t.doneAt), now));
  const spent = state.expenses.filter((e) => sameDay(new Date(e.at), now)).reduce((s, e) => s + e.amount, 0);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const items = upcoming(state, tomorrow).filter((i) => sameDay(i.at, tomorrow));
  return [
    '🌙 Podsumowanie dnia',
    `✅ Zrobione dziś: ${done.length}${done.length ? ' – ' + done.map((t) => t.text).join(', ') : ''}`,
    `📋 Zostało otwartych: ${openTasks(state).length}`,
    `💸 Wydane dziś: ${money(spent)}`,
    '',
    items.length ? `Jutro:\n${items.map((i) => `${fmtTime(i.at)}  ${i.text}`).join('\n')}` : 'Jutro kalendarz jest pusty.',
  ].join('\n');
}

/**
 * Obsługuje jedną wiadomość. Zwraca Promise<{ reply, changed }>.
 * - komendy /… i proste polecenia z reguł („zadanie: …”, „wydatek 45 zł …”) → reguły (szybko, za darmo)
 * - wszystko inne → mózg AI (jeśli jest klucz), inaczej podpowiedź z /pomoc
 * Komendę /start obsługuje bot (potrzebuje danych z Telegrama).
 */
export async function handle(text, store, now = new Date(), { useBrain = brainEnabled(), via = 'web', files = [] } = {}) {
  // Załączniki: tylko istniejące pliki; z plikami zawsze odpowiada mózg AI
  files = files.map(Number).filter((id) => (store.state.files || []).some((f) => f.id === id)).slice(0, 10);
  if (files.length) {
    if (!text.trim()) text = files.length === 1 ? '(wysłałem załącznik)' : `(wysłałem ${files.length} załączniki)`;
    if (!useBrain) {
      const reply = 'Żeby oglądać zdjęcia i pliki, potrzebuję mózgu AI (klucz ANTHROPIC_API_KEY).';
      logChat(store, 'user', text, now, via, files);
      logChat(store, 'assistant', reply, now, via);
      return { reply };
    }
  }
  const cmd = files.length ? { type: 'unknown' } : parse(text, now);
  if (cmd.type === 'command') return handleRules(cmd, store, now);

  // Propozycje Jarvisa (zlecenie dla Claude Code, mocniejsze myślenie) dotyczą tylko najbliższej odpowiedzi szefa.
  // O wysłaniu decyduje kod po wyraźnym „tak”, nie model.
  // Maile: szkice przygotowane przez Jarvisa wychodzą dopiero po „tak” (30 min) albo po „wyślij przypomnienia / maile”
  const mailIds = takeEmailConsent(store, text, now);
  const sendAll = !mailIds && SEND_REMINDERS.test(text) && drafts(store.state).length > 0;
  if (mailIds || sendAll) {
    logChat(store, 'user', text, now, via, files);
    let reply;
    try {
      reply = await sendDrafts(store, sendAll ? null : mailIds, now);
    } catch (e) {
      reply = `Nie udało się wysłać: ${e.message}`;
    }
    logChat(store, 'assistant', reply, now, via);
    return { reply, changed: true };
  }

  const job = takeDelegationConsent(store, text, now);
  const deep = takeDeepConsent(store, text, now);
  if (job) {
    logChat(store, 'user', text, now, via, files);
    let reply;
    try {
      const attached = (job.files || []).map((id) => findFile(store.state, id)).filter(Boolean)
        .map((f) => ({ name: f.name, mime: f.mime, size: f.size, url: publicUrl(f) }));
      const r = await fireRoutine({ ...job, files: attached });
      logDelegation(store, { repo: job.repo, task: job.task, url: r.url, sessionId: r.sessionId }, now);
      reply = `🚀 Wysłane do Claude Code (${job.repo || 'repo do wskazania'}). Pracuje w chmurze na nowej gałęzi i otworzy pull request.${r.url ? `\n\nPodgląd na żywo: ${r.url}` : ''}`;
    } catch (e) {
      reply = `Nie udało się wysłać zlecenia: ${e.message}`;
    }
    logChat(store, 'assistant', reply, now, via);
    return { reply, changed: true };
  }

  const ruleHit = cmd.type !== 'unknown' && !cmd.error;
  if (ruleHit || !useBrain) {
    const result = handleRules(cmd, store, now);
    logChat(store, 'user', text, now, via);
    logChat(store, 'assistant', result.reply, now, via);
    return result;
  }

  logChat(store, 'user', text, now, via, files);
  let result;
  try {
    result = await think(store, now, { ...(deep ? { effort: deep } : {}), via });
    if (deep) result = { ...result, reply: `${result.reply}\n\n🧠 (myślałem na poziomie: ${deep === 'max' ? 'maksymalnym' : 'wysokim'})` };
  } catch (e) {
    console.error('[brain]', e?.status ?? '', e?.message ?? e);
    result = { reply: `${describeError(e)}\n\n${cmd.error || 'Proste polecenia nadal działają – wpisz /pomoc.'}` };
  }
  logChat(store, 'assistant', result.reply, now, via);
  return result;
}

function handleRules(cmd, store, now) {
  const s = store.state;
  if (cmd.error) return { reply: cmd.error };

  switch (cmd.type) {
    case 'task': {
      s.tasks.push({ id: store.newId(), text: cmd.text, status: 'todo', createdAt: now.toISOString(), doneAt: null });
      store.save();
      return { reply: `✅ Dodałem zadanie: ${cmd.text} (nr ${openTasks(s).length})`, changed: true };
    }
    case 'note': {
      s.notes.push({ id: store.newId(), text: cmd.text, at: now.toISOString() });
      store.save();
      return { reply: '📝 Zapisane w notatkach.', changed: true };
    }
    case 'expense': {
      s.expenses.push({ id: store.newId(), amount: cmd.amount, desc: cmd.desc, category: cmd.category, business: cmd.business, at: now.toISOString() });
      store.save();
      return { reply: `💸 Wydatek ${money(cmd.amount)} – ${cmd.desc} (${cmd.category}${cmd.business ? ', firmowy' : ''})`, changed: true };
    }
    case 'reminder': {
      s.reminders.push({ id: store.newId(), text: cmd.text, at: cmd.at.toISOString(), sent: false });
      store.save();
      return { reply: `⏰ Przypomnę ${fmtWhen(cmd.at, now)}: ${cmd.text}`, changed: true };
    }
    case 'meeting': {
      s.events.push({ id: store.newId(), text: cmd.text, at: cmd.at.toISOString(), notified: false });
      store.save();
      return { reply: `📅 W kalendarzu: ${fmtWhen(cmd.at, now)} – ${cmd.text}. Dam znać 15 min wcześniej.`, changed: true };
    }
    case 'command':
      return runCommand(cmd, store, now);
    default:
      return {
        reply: brainEnabled()
          ? 'Nie zrozumiałem. Wpisz /pomoc.'
          : 'Bez mózgu AI rozumiem tylko polecenia z listy (dodaj ANTHROPIC_API_KEY w Renderze). Wpisz /pomoc.',
      };
  }
}

function runCommand({ name, args }, store, now) {
  const s = store.state;
  switch (name) {
    case 'pomoc':
    case 'help':
      return { reply: HELP };
    case 'dzis':
    case 'today':
      return { reply: todayView(s, now) };
    case 'zadania':
      return { reply: tasksView(s) };
    case 'zrobione':
    case 'done': {
      const n = Number(args[0]);
      const open = openTasks(s);
      if (!n || n < 1 || n > open.length) return { reply: `Podaj numer zadania z listy, np. /zrobione 1.\n\n${tasksView(s)}` };
      const t = open[n - 1];
      t.status = 'done';
      t.doneAt = now.toISOString();
      store.save();
      return { reply: `✔️ Zrobione: ${t.text}`, changed: true };
    }
    case 'wydatki':
      return { reply: expensesView(s, now) };
    case 'przypomnienia': {
      const list = s.reminders.filter((r) => !r.sent).sort((a, b) => new Date(a.at) - new Date(b.at));
      return { reply: list.length ? ['⏰ Przypomnienia:', ...list.map((r) => `• ${fmtWhen(new Date(r.at), now)} – ${r.text}`)].join('\n') : 'Brak zaplanowanych przypomnień.' };
    }
    case 'notatki': {
      const list = s.notes.slice(-10).reverse();
      return { reply: list.length ? ['📝 Ostatnie notatki:', ...list.map((n) => `• ${n.text}`)].join('\n') : 'Brak notatek.' };
    }
    case 'briefing':
      return { reply: briefing(s, now) };
    case 'pamiec': {
      const mem = s.memory || [];
      return { reply: mem.length ? ['🧠 Co o Tobie wiem:', ...mem.map((m) => `• ${m.text}`)].join('\n') : 'Jeszcze nic o Tobie nie zapamiętałem. Opowiedz mi coś o sobie. 🙂' };
    }
    case 'podsumowanie':
      return { reply: eveningSummary(s, now) };
    default:
      return { reply: `Nie znam komendy /${name}. Wpisz /pomoc.` };
  }
}

const YES = /^\s*(tak|ta|ok|okej|okey|dawaj|jasne|zgoda|przełącz|przelacz|leć|lec|rób|rob|yes|pewnie|no tak|wyślij|wyslij|wysyłaj|wysylaj)(?=$|[\s,.!?])/i;

/** Zwraca poziom (high/max), jeśli szef zgodził się na propozycję Jarvisa; propozycja ważna 30 min i tylko na jedną odpowiedź. */
export function takeDeepConsent(store, text, now = new Date()) {
  const p = store.state.pendingDeep;
  if (!p) return null;
  delete store.state.pendingDeep;
  store.save();
  const fresh = now - new Date(p.at) < 30 * 60 * 1000;
  return fresh && YES.test(text) ? p.level : null;
}

/** Zwraca id maili do wysłania, jeśli szef zgodził się na wysyłkę zaproponowaną przez Jarvisa (ważne 30 min, jedna odpowiedź). */
export function takeEmailConsent(store, text, now = new Date()) {
  const p = store.state.pendingEmails;
  if (!p) return null;
  delete store.state.pendingEmails;
  store.save();
  const fresh = now - new Date(p.at) < 30 * 60 * 1000;
  return fresh && YES.test(text) && p.ids?.length ? p.ids : null;
}

/** Zwraca zlecenie do wysłania, jeśli szef zgodził się na propozycję Jarvisa (ważna 30 min, jedna odpowiedź). */
export function takeDelegationConsent(store, text, now = new Date()) {
  const p = store.state.pendingDelegation;
  if (!p) return null;
  delete store.state.pendingDelegation;
  store.save();
  const fresh = now - new Date(p.at) < 30 * 60 * 1000;
  return fresh && YES.test(text) ? p : null;
}
