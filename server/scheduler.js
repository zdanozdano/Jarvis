// Harmonogram: co 30 s sprawdza przypomnienia, spotkania (15 min wcześniej),
// poranny briefing i wieczorne podsumowanie. Czas lokalny serwera (TZ=Europe/Warsaw).

import { briefing, eveningSummary, fmtTime, dayKey } from './jarvis.js';
import { checkPayments } from './mail.js';
import { syncLive, sources as crmSources } from './crm.js';

const MIN = 60 * 1000;
// Jeśli serwer spał i obudził się później, briefing wysyłamy maksymalnie tyle po czasie.
const LATE_WINDOW = 3 * 60 * MIN;

function timeToday(hhmm, now) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
}

/**
 * Jedno sprawdzenie. notify(text) wysyła wiadomość do szefa.
 * Zwraca listę wysłanych wiadomości (ułatwia testy).
 */
export async function tick(store, notify, now = new Date()) {
  const s = store.state;
  const sent = [];
  // Zwraca true, gdy wiadomość poszła. Przy błędzie (np. brak szefa, brak sieci)
  // pozycja zostaje niewysłana i harmonogram spróbuje ponownie przy następnym sprawdzeniu.
  const send = async (text) => {
    try {
      await notify(text);
      sent.push(text);
      return true;
    } catch (e) {
      console.error('[scheduler] nie wysłano:', e.message);
      return false;
    }
  };
  let changed = false;

  for (const r of s.reminders) {
    if (!r.sent && new Date(r.at) <= now) {
      if (await send(`⏰ Przypomnienie: ${r.text}`)) {
        r.sent = true;
        changed = true;
      }
    }
  }

  for (const e of s.events) {
    const at = new Date(e.at);
    if (!e.notified && at - now <= 15 * MIN && at > new Date(now.getTime() - 5 * MIN)) {
      const mins = Math.max(0, Math.round((at - now) / MIN));
      if (await send(`📅 ${mins > 0 ? `Za ${mins} min` : 'Teraz'} (${fmtTime(at)}): ${e.text}`)) {
        e.notified = true;
        changed = true;
      }
    }
  }

  const today = dayKey(now);
  const st = s.settings;
  const due = (hhmm) => {
    const t = timeToday(hhmm, now);
    return now >= t && now - t < LATE_WINDOW;
  };

  if (st.briefingEnabled && s.meta.lastBriefing !== today && due(st.briefingTime)) {
    if (await send(briefing(s, now))) {
      s.meta.lastBriefing = today;
      changed = true;
    }
  }

  if (st.summaryEnabled && s.meta.lastSummary !== today && due(st.summaryTime)) {
    if (await send(eveningSummary(s, now))) {
      s.meta.lastSummary = today;
      changed = true;
    }
  }

  // Płatności klientów: raz dziennie od 9:00 – szkice (albo automatyczna wysyłka) przypomnień
  if ((s.payments || []).some((p) => p.status === 'open') && s.meta.lastPaymentCheck !== today && now >= timeToday('09:00', now)) {
    s.meta.lastPaymentCheck = today;
    changed = true;
    try {
      const msg = await checkPayments(store, now);
      if (msg) await send(msg);
    } catch (e) {
      console.error('[płatności]', e.message);
    }
  }

  // CRM na żywo (Supabase): odświeżenie co 30 min
  if (crmSources(s).some((c) => c.kind === 'supabase') && now - new Date(s.meta.lastCrmSync || 0) >= 30 * MIN) {
    s.meta.lastCrmSync = now.toISOString();
    changed = true;
    syncLive(store, now).catch((e) => console.error('[crm]', e.message));
  }

  // Sprzątanie: wysłane przypomnienia i stare spotkania starsze niż 30 dni
  const cutoff = now.getTime() - 30 * 24 * 60 * MIN;
  const before = s.reminders.length + s.events.length;
  s.reminders = s.reminders.filter((r) => !r.sent || new Date(r.at).getTime() > cutoff);
  s.events = s.events.filter((e) => new Date(e.at).getTime() > cutoff);
  if (s.reminders.length + s.events.length !== before) changed = true;

  if (changed) store.save();
  return sent;
}

export function startScheduler(store, notify, intervalMs = 30 * 1000) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await tick(store, notify);
    } catch (e) {
      console.error('[scheduler]', e);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(run, intervalMs);
  run();
  return () => clearInterval(timer);
}
