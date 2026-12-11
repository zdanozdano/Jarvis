// Maile do klientów i przypomnienia o płatnościach.
// Wysyłka przez Brevo (HTTPS API – działa też na darmowym Renderze, który blokuje zwykły SMTP).
// Konfiguracja w panelu (Klienci → Poczta): klucz API Brevo (sekret), adres nadawcy i podpis.
// Zasada: Jarvis przygotowuje maile jako szkice; wysyła je szef (przycisk w panelu albo „tak” / „wyślij maile”).
// Przypomnienia o płatnościach mogą iść same, tylko gdy szef włączy to w panelu.

const BREVO = 'https://api.brevo.com/v3/smtp/email';
let fetchImpl = (...a) => fetch(...a);
export const _setFetch = (f) => (fetchImpl = f);

const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i;
export const validEmail = (e) => EMAIL.test(String(e || '').trim());
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);

const outbox = (state) => (state.outbox ||= []);
const payments = (state) => (state.payments ||= []);
export const mailSettings = (state) => (state.mail ||= { fromEmail: '', fromName: '', signature: '', autoReminders: false });
const apiKey = (state) => (process.env.BREVO_API_KEY || '').trim() || state.secrets?.brevo || '';
export const mailEnabled = (state) => Boolean(apiKey(state) && validEmail(mailSettings(state).fromEmail));

export function saveMailSettings(store, { apiKey: key, fromEmail, fromName, signature, autoReminders }) {
  const m = mailSettings(store.state);
  if (fromEmail !== undefined) {
    if (fromEmail && !validEmail(fromEmail)) throw new Error('Zły adres nadawcy.');
    m.fromEmail = clean(fromEmail, 120);
  }
  if (fromName !== undefined) m.fromName = clean(fromName, 80);
  if (signature !== undefined) m.signature = clean(signature, 600);
  if (autoReminders !== undefined) m.autoReminders = Boolean(autoReminders);
  if (key) {
    const k = String(key).trim();
    if (!/^xkeysib-[A-Za-z0-9-]{20,}$/.test(k)) throw new Error('To nie wygląda na klucz API Brevo (zaczyna się od „xkeysib-”).');
    (store.state.secrets ||= {}).brevo = k;
  }
  store.save();
  return mailView(store.state);
}

export const mailView = (state) => {
  const m = mailSettings(state);
  return { enabled: mailEnabled(state), hasKey: Boolean(apiKey(state)), fromEmail: m.fromEmail, fromName: m.fromName, signature: m.signature, autoReminders: m.autoReminders };
};

const withSignature = (state, body) => {
  const sig = mailSettings(state).signature;
  return sig && !body.includes(sig) ? `${body.trim()}\n\n${sig}` : body.trim();
};

/** Szkic maila w skrzynce (nic nie wychodzi). */
export function draftEmail(store, { to, toName = '', subject, body, kind = 'manual', paymentId = null }, now = new Date()) {
  const addr = clean(to, 160);
  if (!validEmail(addr)) throw new Error(`Zły adres e-mail: ${to || '(pusty)'}.`);
  if (!clean(subject)) throw new Error('Brak tematu maila.');
  if (!clean(body, 20000)) throw new Error('Pusta treść maila.');
  const d = {
    id: store.newId(), to: addr, toName: clean(toName, 120), subject: clean(subject, 200), body: withSignature(store.state, clean(body, 20000)),
    kind, paymentId, status: 'draft', at: now.toISOString(), sentAt: null, error: null,
  };
  outbox(store.state).push(d);
  pruneOutbox(store.state);
  store.save();
  return d;
}

function pruneOutbox(state) {
  const list = outbox(state);
  const sent = list.filter((m) => m.status === 'sent');
  if (sent.length > 100) {
    const drop = new Set(sent.slice(0, sent.length - 100).map((m) => m.id));
    state.outbox = list.filter((m) => !drop.has(m.id));
  }
}

const html = (text) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">${text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`;

async function deliver(state, m) {
  const key = apiKey(state);
  const s = mailSettings(state);
  if (!key) throw new Error('Poczta nie jest podłączona (brak klucza Brevo – panel → Klienci → Poczta).');
  if (!validEmail(s.fromEmail)) throw new Error('Brak adresu nadawcy (panel → Klienci → Poczta).');
  const res = await fetchImpl(BREVO, {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: s.fromEmail, ...(s.fromName ? { name: s.fromName } : {}) },
      to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }],
      replyTo: { email: s.fromEmail },
      subject: m.subject,
      textContent: m.body,
      htmlContent: html(m.body),
    }),
  });
  if (res.ok) return;
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('Brevo odrzucił klucz API.');
  if (/sender/i.test(body.message || '')) throw new Error(`Brevo: adres nadawcy ${s.fromEmail} nie jest zweryfikowany (Brevo → Senders).`);
  throw new Error(`Brevo nie wysłał maila (${res.status}${body.message ? `: ${body.message}` : ''}).`);
}

/** Wysyła szkic. Zwraca maila. */
export async function sendEmail(store, id, now = new Date()) {
  const m = outbox(store.state).find((x) => x.id === Number(id));
  if (!m) throw new Error(`Nie ma maila id=${id}.`);
  if (m.status === 'sent') return m;
  try {
    await deliver(store.state, m);
    m.status = 'sent';
    m.sentAt = now.toISOString();
    m.error = null;
    if (m.paymentId) {
      const p = payments(store.state).find((x) => x.id === m.paymentId);
      if (p) p.lastReminder = now.toISOString();
    }
  } catch (e) {
    m.status = 'error';
    m.error = e.message;
    throw e;
  } finally {
    store.save();
  }
  return m;
}

/** Wysyła wszystkie szkice (albo podane id). Zwraca opis. */
export async function sendDrafts(store, ids = null, now = new Date()) {
  const list = outbox(store.state).filter((m) => (m.status === 'draft' || m.status === 'error') && (!ids || ids.includes(m.id)));
  if (!list.length) return 'Nie ma maili do wysłania.';
  const ok = [], bad = [];
  for (const m of list) {
    try { await sendEmail(store, m.id, now); ok.push(m); } catch (e) { bad.push(`${m.to}: ${e.message}`); }
  }
  return [ok.length ? `📧 Wysłane (${ok.length}): ${ok.map((m) => m.to).join(', ')}` : '', bad.length ? `⚠️ Nie wyszło: ${bad.join('; ')}` : ''].filter(Boolean).join('\n');
}

export function deleteDraft(store, id) {
  const list = outbox(store.state);
  const i = list.findIndex((m) => m.id === Number(id) && m.status !== 'sent');
  if (i < 0) return null;
  const [m] = list.splice(i, 1);
  store.save();
  return m;
}

export const drafts = (state) => outbox(state).filter((m) => m.status !== 'sent');
export const outboxView = (state) => outbox(state).slice(-60).reverse();

// ---------- Płatności ----------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const fmtDate = (k) => k.split('-').reverse().join('.');
export const fmtAmount = (n, cur = 'PLN') => `${Number(n).toLocaleString('pl-PL', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })} ${cur === 'PLN' ? 'zł' : cur}`;

export function addPayment(store, { client, email, amount, due, description = '', currency = 'PLN' }, now = new Date()) {
  const a = Number(String(amount).replace(',', '.'));
  if (!clean(client)) throw new Error('Podaj klienta.');
  if (!(a > 0)) throw new Error('Kwota musi być większa od zera.');
  if (!DATE.test(String(due))) throw new Error('Termin w formacie RRRR-MM-DD.');
  if (email && !validEmail(email)) throw new Error(`Zły adres e-mail: ${email}.`);
  const p = {
    id: store.newId(), client: clean(client, 120), email: clean(email, 160), amount: Math.round(a * 100) / 100, currency: clean(currency, 5) || 'PLN',
    due: String(due), description: clean(description, 200), status: 'open', stages: [], createdAt: now.toISOString(), paidAt: null, lastReminder: null,
  };
  payments(store.state).push(p);
  store.save();
  return p;
}

export function markPaid(store, id, now = new Date()) {
  const p = payments(store.state).find((x) => x.id === Number(id));
  if (!p) throw new Error(`Nie ma płatności id=${id}.`);
  p.status = 'paid';
  p.paidAt = now.toISOString();
  // niewysłane przypomnienia dla tej płatności znikają
  store.state.outbox = outbox(store.state).filter((m) => !(m.paymentId === p.id && m.status !== 'sent'));
  store.save();
  return p;
}

export function removePayment(store, id) {
  const list = payments(store.state);
  const i = list.findIndex((x) => x.id === Number(id));
  if (i < 0) return null;
  const [p] = list.splice(i, 1);
  store.state.outbox = outbox(store.state).filter((m) => !(m.paymentId === p.id && m.status !== 'sent'));
  store.save();
  return p;
}

export const paymentsView = (state, now = new Date()) => {
  const today = dayKey(now);
  return payments(state).slice().sort((a, b) => (a.status === b.status ? a.due.localeCompare(b.due) : a.status === 'open' ? -1 : 1))
    .map((p) => ({ ...p, daysLeft: daysBetween(today, p.due) }));
};

export function paymentsText(state, now = new Date()) {
  const list = paymentsView(state, now).filter((p) => p.status === 'open');
  if (!list.length) return 'Brak otwartych płatności.';
  const sum = list.reduce((n, p) => n + p.amount, 0);
  return [`Otwarte płatności: ${list.length}, razem ${fmtAmount(sum)}`, ...list.map((p) => `id=${p.id}: ${p.client} – ${fmtAmount(p.amount, p.currency)}${p.description ? ` (${p.description})` : ''}, termin ${fmtDate(p.due)}${p.daysLeft < 0 ? ` – ${-p.daysLeft} dni po terminie` : p.daysLeft === 0 ? ' – dziś' : ` – za ${p.daysLeft} dni`}${p.email ? '' : ' · brak e-maila'}`)].join('\n');
}

// Kiedy przypominać: 3 dni przed, w dniu terminu, 3, 7 i 14 dni po
const STAGES = [
  { key: 'przed', when: -3 },
  { key: 'termin', when: 0 },
  { key: 'po3', when: 3 },
  { key: 'po7', when: 7 },
  { key: 'po14', when: 14 },
];

export function reminderText(state, p, stage) {
  const kw = fmtAmount(p.amount, p.currency);
  const za = p.description ? ` za ${p.description}` : '';
  const lines = {
    przed: `uprzejmie przypominam, że ${fmtDate(p.due)} mija termin płatności ${kw}${za}.`,
    termin: `uprzejmie przypominam, że dziś (${fmtDate(p.due)}) mija termin płatności ${kw}${za}.`,
    po3: `w naszych zapisach nie widzę jeszcze płatności ${kw}${za}, której termin minął ${fmtDate(p.due)}. Proszę o jej uregulowanie.`,
    po7: `przypominam o zaległej płatności ${kw}${za} (termin minął ${fmtDate(p.due)}, tydzień temu). Proszę o pilne uregulowanie albo informację, kiedy mogę się jej spodziewać.`,
    po14: `płatność ${kw}${za} jest zaległa już dwa tygodnie (termin: ${fmtDate(p.due)}). Proszę o pilny kontakt w tej sprawie.`,
  };
  return {
    subject: stage === 'przed' || stage === 'termin' ? `Przypomnienie o płatności${za}` : `Zaległa płatność${za}`,
    body: `Dzień dobry,\n\n${lines[stage]}\n\nJeśli płatność została już wysłana, proszę zignorować tę wiadomość.\n\nPozdrawiam${mailSettings(state).fromName ? `\n${mailSettings(state).fromName}` : ''}`,
  };
}

/**
 * Codzienne sprawdzenie płatności: dla każdego etapu, który właśnie wypada, przygotowuje szkic
 * przypomnienia (albo wysyła od razu, gdy szef włączył automat). Zwraca tekst powiadomienia lub ''.
 */
export async function checkPayments(store, now = new Date()) {
  const state = store.state;
  const today = dayKey(now);
  const made = [];
  const noEmail = [];
  for (const p of payments(state)) {
    if (p.status !== 'open') continue;
    const d = daysBetween(p.due, today); // dni po terminie (ujemne = przed)
    const stage = [...STAGES].reverse().find((s) => d >= s.when && (d - s.when < 3 || (s.key === 'po14' && !p.stages.length)));
    if (!stage || p.stages.includes(stage.key)) continue;
    p.stages.push(stage.key);
    if (!p.email) { noEmail.push(p); continue; }
    const t = reminderText(state, p, stage.key);
    made.push(draftEmail(store, { to: p.email, toName: p.client, subject: t.subject, body: t.body, kind: 'reminder', paymentId: p.id }, now));
  }
  store.save();
  if (!made.length && !noEmail.length) return '';
  const lines = [];
  if (made.length) {
    const who = made.map((m) => `${m.toName || m.to}`).join(', ');
    if (mailSettings(state).autoReminders && mailEnabled(state)) {
      lines.push(await sendDrafts(store, made.map((m) => m.id), now));
      lines[0] = `💸 Przypomnienia o płatnościach poszły same.\n${lines[0]}`;
    } else {
      lines.push(`💸 Przygotowałem ${made.length} ${made.length === 1 ? 'przypomnienie' : 'przypomnienia'} o płatności: ${who}. Napisz „wyślij przypomnienia” albo zobacz je w panelu → Klienci.`);
    }
  }
  if (noEmail.length) lines.push(`⚠️ Termin płatności (brak e-maila klienta, przypomnij sam): ${noEmail.map((p) => `${p.client} ${fmtAmount(p.amount, p.currency)}`).join(', ')}`);
  return lines.join('\n');
}

export const SEND_REMINDERS = /^\s*(wy[sś]lij|wysy[lł]aj|puszczaj|leć z)\s+(te\s+|wszystkie\s+)?(przypomnienia|maile|maila|wiadomo[sś]ci)\b/i;
