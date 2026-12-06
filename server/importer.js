// Import danych z innych aplikacji: wydatki z CSV albo JSON.
// Rozpoznaje typowe nazwy kolumn po polsku i angielsku.

import { categorize, fold } from '../shared/parser.js';

/** Prosty parser CSV: przecinek, średnik albo tabulator; obsługuje cudzysłowy. */
export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t', ','].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => fold(h.trim()));
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const COLS = {
  amount: ['kwota', 'amount', 'suma', 'wartosc', 'cena', 'price', 'value', 'koszt', 'kwota transakcji'],
  date: ['data', 'date', 'data operacji', 'data transakcji', 'dzien', 'createdat', 'created_at', 'timestamp', 'at'],
  desc: ['opis', 'description', 'desc', 'nazwa', 'name', 'tytul', 'title', 'note', 'notatka', 'kontrahent', 'odbiorca', 'merchant'],
  category: ['kategoria', 'category', 'cat', 'typ'],
  business: ['firmowy', 'business', 'biznes', 'firma'],
};

function pick(row, keys) {
  const entries = Object.entries(row).map(([k, v]) => [fold(String(k)).trim(), v]);
  for (const key of keys) {
    const hit = entries.find(([k]) => k === key);
    if (hit && hit[1] !== '' && hit[1] != null) return hit[1];
  }
  return undefined;
}

function parseAmount(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/\s|zł|zl|pln/gi, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function parseDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v > 1e12 ? v : v * 1000);
  const s = String(v).trim();
  let m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 12), +(m[5] || 0));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12, 0);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const CATS = ['jedzenie', 'transport', 'rachunki', 'rozrywka', 'zdrowie', 'dom', 'ubrania', 'inne'];

/** Zamienia wiersze (z CSV albo JSON) na wydatki. Wydatki ujemne (np. z wyciągu) liczymy jako dodatnie. */
export function rowsToExpenses(rows, now = new Date()) {
  const out = [];
  let skipped = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') { skipped++; continue; }
    const amount = Math.abs(parseAmount(pick(row, COLS.amount)));
    if (!amount || Number.isNaN(amount)) { skipped++; continue; }
    const desc = String(pick(row, COLS.desc) ?? 'bez opisu').slice(0, 200);
    const rawCat = fold(String(pick(row, COLS.category) ?? ''));
    const category = CATS.includes(rawCat) ? rawCat : categorize(`${desc} ${rawCat}`);
    const b = pick(row, COLS.business);
    out.push({
      amount: Math.round(amount * 100) / 100,
      desc,
      category,
      business: b === true || /^(1|tak|true|yes|t)$/i.test(String(b ?? '')),
      at: (parseDate(pick(row, COLS.date)) || now).toISOString(),
    });
  }
  return { expenses: out, skipped };
}

/** Wczytuje plik (tekst) z wydatkami: CSV albo JSON (tablica lub { expenses: [...] }). */
export function parseExpenseFile(text, now = new Date()) {
  const t = String(text).trim();
  let rows;
  if (t.startsWith('[') || t.startsWith('{')) {
    const data = JSON.parse(t);
    rows = Array.isArray(data) ? data : data.expenses || data.wydatki || data.items || data.data || [];
  } else {
    rows = parseCSV(t);
  }
  return rowsToExpenses(rows, now);
}

/** Dodaje wydatki do stanu, pomijając duplikaty (ta sama data, kwota i opis). */
export function importExpenses(store, expenses) {
  const s = store.state;
  const key = (e) => `${e.at.slice(0, 10)}|${e.amount}|${fold(e.desc)}`;
  const seen = new Set(s.expenses.map(key));
  let added = 0;
  for (const e of expenses) {
    const k = key(e);
    if (seen.has(k)) continue;
    seen.add(k);
    s.expenses.push({ id: store.newId(), ...e });
    added++;
  }
  s.expenses.sort((a, b) => a.at.localeCompare(b.at));
  if (added) store.save();
  return { added, duplicates: expenses.length - added };
}
