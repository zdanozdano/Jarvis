// Operacje na danych Jarvisa – wspólne dla reguł (parser) i mózgu AI (narzędzia).

import { categorize } from '../shared/parser.js';

const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();

export function addTask(store, text, now = new Date()) {
  const t = { id: store.newId(), text, status: 'todo', createdAt: iso(now), doneAt: null };
  store.state.tasks.push(t);
  store.save();
  return t;
}

export function completeTask(store, id, now = new Date()) {
  const t = store.state.tasks.find((x) => x.id === Number(id) && x.status !== 'done');
  if (!t) return null;
  t.status = 'done';
  t.doneAt = iso(now);
  store.save();
  return t;
}

export function addExpense(store, { amount, desc, category, business = false }, now = new Date()) {
  const e = {
    id: store.newId(),
    amount: Math.round(Number(amount) * 100) / 100,
    desc: desc || 'bez opisu',
    category: category || categorize(desc || ''),
    business: Boolean(business),
    at: iso(now),
  };
  store.state.expenses.push(e);
  store.save();
  return e;
}

export function addEvent(store, text, at) {
  const e = { id: store.newId(), text, at: iso(at), notified: false };
  store.state.events.push(e);
  store.save();
  return e;
}

export function addReminder(store, text, at) {
  const r = { id: store.newId(), text, at: iso(at), sent: false };
  store.state.reminders.push(r);
  store.save();
  return r;
}

export function addNote(store, text, now = new Date()) {
  const n = { id: store.newId(), text, at: iso(now) };
  store.state.notes.push(n);
  store.save();
  return n;
}

/** Usuwa zadanie, spotkanie, przypomnienie, notatkę albo wydatek po id. */
export function deleteItem(store, id) {
  const s = store.state;
  for (const key of ['tasks', 'events', 'reminders', 'notes', 'expenses']) {
    const i = s[key].findIndex((x) => x.id === Number(id));
    if (i >= 0) {
      const [removed] = s[key].splice(i, 1);
      store.save();
      return { kind: key, item: removed };
    }
  }
  return null;
}

// ---------- Pamięć długotrwała ----------

export function remember(store, fact, now = new Date()) {
  const s = store.state;
  s.memory ||= [];
  const norm = fact.trim().toLowerCase();
  const existing = s.memory.find((m) => m.text.trim().toLowerCase() === norm);
  if (existing) return existing;
  const m = { id: store.newId(), text: fact.trim(), at: iso(now) };
  s.memory.push(m);
  if (s.memory.length > 300) s.memory.splice(0, s.memory.length - 300);
  store.save();
  return m;
}

export function forget(store, id) {
  const s = store.state;
  const i = (s.memory || []).findIndex((m) => m.id === Number(id));
  if (i < 0) return null;
  const [m] = s.memory.splice(i, 1);
  store.save();
  return m;
}

// ---------- Historia rozmowy (kontekst dla AI) ----------

export const CHAT_LIMIT = 300; // tyle wiadomości trzymamy (widać je w zakładce Rozmowa)

export function logChat(store, role, text, now = new Date(), via = 'web', files = []) {
  const s = store.state;
  s.chat ||= [];
  s.chat.push({ role, text: String(text).slice(0, 4000), at: iso(now), via, ...(files.length ? { files } : {}) });
  if (s.chat.length > CHAT_LIMIT) s.chat.splice(0, s.chat.length - CHAT_LIMIT);
  store.save();
}
