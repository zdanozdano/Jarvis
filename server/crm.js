// CRM szefa w pamięci Jarvisa: dane (firmy, osoby, telefony, zadania, spotkania) wprost z jego aplikacji.
// Źródła:
//   - kopia zapasowa OVB CRM (JSON z Ustawień → Kopia zapasowa) albo dowolny plik CSV – wgrany w panelu lub w rozmowie
//   - połączenie na żywo z bazą Supabase, w której CRM trzyma dane (tylko odczyt, co 30 min)
// Dane trzymane w kawałkach (dokumenty magazynu), opis źródeł w state.crm.sources.
// Klucz do Supabase w state.secrets.crm[id] – nigdy nie wraca do przeglądarki.

const CHUNK = 600 * 1024;
const MAX_HISTORY = 8;
const cache = new Map(); // id źródła → dane

let fetchImpl = (...a) => fetch(...a);
export const _setFetch = (f) => (fetchImpl = f);

const crm = (state) => (state.crm ||= { sources: [] });
export const sources = (state) => crm(state).sources;
const findSource = (state, id) => sources(state).find((s) => s.id === Number(id)) || null;

const clean = (v, max = 300) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const digits = (t) => String(t || '').replace(/\D/g, '');

/** Normalizuje stan OVB CRM (albo podobny) do zwięzłej postaci, którą Jarvis przeszukuje. */
export function normalizeOvb(raw) {
  let d = raw;
  if (typeof d === 'string') d = JSON.parse(d);
  if (Array.isArray(d)) {
    // wiersze z bazy (Supabase): [{ dane: {...} }, …] – scalamy
    const parts = d.map((r) => normalizeOvb(r?.dane ?? r));
    return {
      firmy: parts.flatMap((p) => p.firmy),
      zadania: parts.flatMap((p) => p.zadania),
      wydarzenia: parts.flatMap((p) => p.wydarzenia),
    };
  }
  if (d && typeof d === 'object' && !Array.isArray(d.spolki) && d.dane) d = d.dane;
  if (d && typeof d === 'object' && !Array.isArray(d.spolki) && d.stan) d = d.stan;
  if (!d || typeof d !== 'object' || !Array.isArray(d.spolki)) {
    throw new Error('To nie wygląda na kopię OVB CRM (brak listy „spolki”). Wgraj plik z Ustawień → Kopia zapasowa albo CSV.');
  }
  const firmy = d.spolki.filter((s) => s && !s.demo).map((s) => ({
    id: clean(s.id, 60),
    nazwa: clean(s.nazwa || s.nameFull || s.nameShort, 200),
    rodzaj: s.rodzaj || 'spolka',
    miasto: clean(s.miasto, 80),
    adres: clean(s.adres, 160),
    nip: clean(s.nip, 20),
    krs: clean(s.krs, 20),
    email: clean(s.email, 120),
    www: clean(s.www, 160),
    branza: clean(s.branza || s.kategoria, 80),
    etap: s.etap || '',
    wynik: s.rozstrzygniecie || '',
    score: typeof s.score === 'number' ? s.score : null,
    oznaczenie: s.oznaczenie || '',
    nieDzwonic: Boolean(s.nieDzwonic),
    telefony: (s.telefony || []).map((t) => ({
      numer: clean(t.numer, 30), osoba: clean(t.osoba, 80), typ: t.typ || '', zrodlo: clean(t.zrodlo, 120), weryfikacja: t.weryfikacja || '',
    })).filter((t) => t.numer),
    osoby: (s.zarzad || []).map((o) => clean(`${o.imiona || ''} ${o.nazwisko || ''}`.trim() + (o.funkcja ? ` (${o.funkcja})` : ''), 120)).filter(Boolean),
    notatki: clean(s.notatki, 1500),
    historia: (s.historia || []).slice(-MAX_HISTORY).map((h) => `${String(h.data || '').slice(0, 10)} ${h.typ || ''}: ${clean(h.tresc, 240)}`),
    dodano: String(s.dodano || '').slice(0, 10),
  }));
  const zadania = (d.zadania || []).filter((z) => z && !z.demo).map((z) => ({
    id: clean(z.id, 60), firmaId: z.spolkaId || null, tytul: clean(z.tytul, 200), termin: clean(z.termin, 10), godzina: clean(z.godzina, 5), typ: z.typ || '', zrobione: Boolean(z.zrobione), notatka: clean(z.notatka, 300),
  }));
  const wydarzenia = (d.wydarzenia || []).filter((w) => w && !w.demo).map((w) => ({
    id: clean(w.id, 60), firmaId: w.spolkaId || null, tytul: clean(w.tytul, 200), data: clean(w.data, 10), od: clean(w.godzinaOd, 5), do: clean(w.godzinaDo, 5), miejsce: clean(w.miejsce, 160), opis: clean(w.opis, 300),
  }));
  return { firmy, zadania, wydarzenia };
}

/** Prosty parser CSV (separator , albo ; – wykrywany, cudzysłowy obsługiwane). */
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const COLS = {
  nazwa: /^(nazwa|firma|spolka|company|klient|client|name|imie i nazwisko|imie_nazwisko|pelna nazwa)$/,
  imie: /^(imie|imiona|first ?name)$/,
  nazwisko: /^(nazwisko|last ?name|surname)$/,
  telefon: /(telefon|phone|tel\b|komorka|numer)/,
  email: /(e-?mail|mail)/,
  miasto: /^(miasto|city|miejscowosc)$/,
  nip: /^nip$/,
  notatki: /(notatk|uwagi|opis|notes|komentarz)/,
  zrodlo: /(zrodlo|od kogo|source|polecil)/,
  status: /^(status|etap)$/,
};

/** CSV z dowolnego CRM / arkusza → firmy/kontakty. */
export function normalizeCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('Plik CSV jest pusty albo ma tylko nagłówek.');
  const head = rows[0].map((h) => fold(h).trim());
  const col = {};
  for (const [k, re] of Object.entries(COLS)) {
    const i = head.findIndex((h, idx) => re.test(h) && !Object.values(col).includes(idx));
    if (i >= 0) col[k] = i;
  }
  if (col.nazwa === undefined && col.imie === undefined && col.nazwisko === undefined && col.telefon === undefined) {
    throw new Error(`Nie rozpoznaję kolumn (${rows[0].slice(0, 8).join(', ')}). Potrzebuję choć jednej z: nazwa/firma, imię, nazwisko, telefon.`);
  }
  const get = (r, k) => (col[k] === undefined ? '' : clean(r[col[k]]));
  const known = new Set(Object.values(col));
  const firmy = rows.slice(1).map((r, i) => {
    const osoba = [get(r, 'imie'), get(r, 'nazwisko')].filter(Boolean).join(' ');
    const extra = head.map((h, idx) => (!known.has(idx) && clean(r[idx]) ? `${rows[0][idx]}: ${clean(r[idx], 120)}` : '')).filter(Boolean).join(' · ');
    const tel = get(r, 'telefon');
    return {
      id: `csv-${i + 1}`,
      nazwa: get(r, 'nazwa') || osoba || tel,
      rodzaj: 'kontakt',
      miasto: get(r, 'miasto'),
      nip: get(r, 'nip'),
      email: get(r, 'email'),
      etap: get(r, 'status'),
      telefony: tel ? [{ numer: tel, osoba, zrodlo: get(r, 'zrodlo') }] : [],
      osoby: osoba && get(r, 'nazwa') ? [osoba] : [],
      notatki: [get(r, 'notatki'), extra].filter(Boolean).join(' · ').slice(0, 1500),
      historia: [],
    };
  }).filter((f) => f.nazwa);
  return { firmy, zadania: [], wydarzenia: [] };
}

function counts(data) {
  return {
    firmy: data.firmy.length,
    telefony: data.firmy.reduce((n, f) => n + f.telefony.length, 0),
    zadania: data.zadania.filter((z) => !z.zrobione).length,
    wydarzenia: data.wydarzenia.length,
  };
}

async function writeData(store, src, data) {
  const json = JSON.stringify(data);
  const old = src.chunks || [];
  const chunks = [];
  for (let i = 0; i < json.length; i += CHUNK) {
    const id = store.newId();
    await store.setDoc(id, { blob: json.slice(i, i + CHUNK) });
    chunks.push(id);
  }
  src.chunks = chunks;
  src.counts = counts(data);
  cache.set(src.id, data);
  for (const id of old) await store.delDoc(id);
}

export async function readData(store, src) {
  if (cache.has(src.id)) return cache.get(src.id);
  const parts = await Promise.all((src.chunks || []).map((id) => store.getDoc(id)));
  if (parts.some((p) => !p?.blob)) throw new Error(`Dane CRM „${src.name}” są niekompletne – wgraj je jeszcze raz.`);
  const data = JSON.parse(parts.map((p) => p.blob).join('') || '{"firmy":[],"zadania":[],"wydarzenia":[]}');
  cache.set(src.id, data);
  return data;
}

/** Wgrywa plik (tekst JSON/CSV) jako źródło CRM. Gdy źródło o tej nazwie istnieje – podmienia jego dane. */
export async function importText(store, { name, text, filename = '' }, now = new Date()) {
  const body = String(text || '').trim();
  if (!body) throw new Error('Pusty plik.');
  const isJson = /^[[{]/.test(body);
  const data = isJson ? normalizeOvb(body) : normalizeCsv(body);
  const label = clean(name, 60) || clean(filename.replace(/\.[a-z0-9]+$/i, ''), 60) || 'CRM';
  const list = sources(store.state);
  let src = list.find((s) => fold(s.name) === fold(label) && s.kind !== 'supabase');
  if (!src) {
    src = { id: store.newId(), name: label, kind: isJson ? 'ovb-kopia' : 'csv', createdAt: now.toISOString() };
    list.push(src);
  }
  await writeData(store, src, data);
  src.kind = isJson ? 'ovb-kopia' : 'csv';
  src.updatedAt = now.toISOString();
  src.lastError = null;
  store.save();
  return src;
}

const SUPA_TABLES = ['dane_aplikacji', 'stan_agenta'];

async function fetchSupabase(url, key, table) {
  const base = String(url || '').trim().replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(base)) throw new Error('Adres Supabase ma wyglądać tak: https://twojprojekt.supabase.co');
  if (!SUPA_TABLES.includes(table)) throw new Error('Nieznana tabela.');
  const res = await fetchImpl(`${base}/rest/v1/${table}?select=dane&limit=20`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (res.status === 401 || res.status === 403) throw new Error('Supabase odrzucił klucz (potrzebny klucz service_role z Project Settings → API).');
  if (res.status === 404) throw new Error(`W tej bazie nie ma tabeli ${table}.`);
  if (!res.ok) throw new Error(`Supabase nie odpowiedział (${res.status}).`);
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) throw new Error(`Tabela ${table} jest pusta – CRM jeszcze nie zapisał tam danych.`);
  return normalizeOvb(rows);
}

/** Podłącza bazę Supabase CRM-a (tylko odczyt). Klucz trafia do sekretów. */
export async function connectSupabase(store, { name, url, key, table }, now = new Date()) {
  const k = String(key || '').trim();
  if (k.length < 20) throw new Error('Wklej klucz service_role z Supabase (Project Settings → API).');
  const t = SUPA_TABLES.includes(table) ? table : 'dane_aplikacji';
  const data = await fetchSupabase(url, k, t);
  const src = { id: store.newId(), name: clean(name, 60) || 'OVB CRM (na żywo)', kind: 'supabase', url: String(url).trim().replace(/\/$/, ''), table: t, createdAt: now.toISOString() };
  sources(store.state).push(src);
  ((store.state.secrets ||= {}).crm ||= {})[src.id] = k;
  await writeData(store, src, data);
  src.updatedAt = now.toISOString();
  src.lastError = null;
  store.save();
  return src;
}

/** Odświeża źródła na żywo (Supabase). Zwraca opis. */
export async function syncLive(store, now = new Date(), { only = null } = {}) {
  const out = [];
  for (const src of sources(store.state)) {
    if (src.kind !== 'supabase' || (only && src.id !== only)) continue;
    try {
      const key = store.state.secrets?.crm?.[src.id];
      if (!key) throw new Error('brak klucza – podłącz bazę jeszcze raz');
      await writeData(store, src, await fetchSupabase(src.url, key, src.table));
      src.updatedAt = now.toISOString();
      src.lastError = null;
      out.push(`${src.name}: ${src.counts.firmy} firm, ${src.counts.telefony} telefonów`);
    } catch (e) {
      src.lastError = e.message;
      out.push(`${src.name}: błąd – ${e.message}`);
    }
  }
  store.save();
  return out;
}

export async function removeSource(store, id) {
  const list = sources(store.state);
  const i = list.findIndex((s) => s.id === Number(id));
  if (i < 0) return null;
  const [src] = list.splice(i, 1);
  for (const c of src.chunks || []) await store.delDoc(c);
  cache.delete(src.id);
  if (store.state.secrets?.crm) delete store.state.secrets.crm[src.id];
  store.save();
  return src;
}

/** Widok źródeł dla panelu (bez kluczy). */
export const sourcesView = (state) => sources(state).map(({ id, name, kind, url, table, counts: c, updatedAt, lastError }) => ({
  id, name, kind, url: kind === 'supabase' ? url : undefined, table, counts: c || { firmy: 0, telefony: 0, zadania: 0, wydarzenia: 0 }, updatedAt, lastError: lastError || null,
}));

const haystack = (f) => fold([f.nazwa, f.miasto, f.adres, f.nip, f.krs, f.email, f.www, f.branza, f.etap, f.wynik, f.osoby.join(' '), f.telefony.map((t) => `${t.numer} ${t.osoba} ${t.zrodlo}`).join(' '), f.notatki].join(' '));

const shortLine = (src, f) => {
  const tel = f.telefony.map((t) => `${t.numer}${t.osoba ? ` (${t.osoba})` : ''}`).slice(0, 3).join(', ');
  return `[${src.id}:${f.id}] ${f.nazwa}${f.miasto ? `, ${f.miasto}` : ''}${f.etap ? ` · etap: ${f.etap}` : ''}${tel ? ` · tel: ${tel}` : ''}${f.email ? ` · ${f.email}` : ''}${f.nieDzwonic ? ' · NIE DZWONIĆ' : ''}`;
};

/** Szukanie po wszystkich CRM-ach: nazwa, osoba, miasto, telefon, NIP, e-mail, notatki. */
export async function searchCrm(store, query = '', { limit = 25, filter = '' } = {}) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const qDigits = digits(query);
  const hits = [];
  let total = 0;
  for (const src of sources(store.state)) {
    const data = await readData(store, src);
    for (const f of data.firmy) {
      if (filter === 'z_telefonem' && !f.telefony.length) continue;
      if (filter === 'z_mailem' && !f.email) continue;
      if (filter === 'nie_dzwonic' && !f.nieDzwonic) continue;
      const hay = haystack(f);
      const ok = !words.length || words.every((w) => hay.includes(w)) || (qDigits.length >= 6 && f.telefony.some((t) => digits(t.numer).includes(qDigits)));
      if (!ok) continue;
      total++;
      if (hits.length < limit) hits.push(shortLine(src, f));
    }
  }
  if (!sources(store.state).length) return 'CRM nie jest jeszcze wgrany. Szef może wgrać kopię zapasową OVB CRM albo CSV (panel → Klienci albo jako załącznik w rozmowie).';
  if (!total) return 'Nic nie znaleziono w CRM.';
  return `${total} wyników${total > hits.length ? ` (pokazuję ${hits.length})` : ''}:\n${hits.join('\n')}`;
}

/** Pełna karta firmy/kontaktu. ref = „źródło:id” albo sama nazwa. */
export async function getCrmRecord(store, ref) {
  const m = /^(\d+):(.+)$/.exec(String(ref || '').trim());
  for (const src of sources(store.state)) {
    if (m && src.id !== Number(m[1])) continue;
    const data = await readData(store, src);
    const f = data.firmy.find((x) => (m ? x.id === m[2] : fold(x.nazwa) === fold(ref)));
    if (!f) continue;
    const zad = data.zadania.filter((z) => z.firmaId === f.id && !z.zrobione);
    const wyd = data.wydarzenia.filter((w) => w.firmaId === f.id);
    return [
      `${f.nazwa} [${src.name}]`,
      [f.miasto, f.adres].filter(Boolean).join(', '),
      f.nip || f.krs ? `NIP ${f.nip || '–'} · KRS ${f.krs || '–'}` : '',
      f.branza ? `Branża: ${f.branza}` : '',
      `Etap: ${f.etap || '–'}${f.wynik ? ` (${f.wynik})` : ''}${f.score !== null && f.score !== undefined ? ` · score ${f.score}` : ''}${f.oznaczenie ? ` · ${f.oznaczenie}` : ''}${f.nieDzwonic ? ' · NIE DZWONIĆ' : ''}`,
      f.email ? `E-mail: ${f.email}` : '',
      f.www ? `WWW: ${f.www}` : '',
      f.osoby.length ? `Osoby: ${f.osoby.join('; ')}` : '',
      f.telefony.length ? `Telefony:\n${f.telefony.map((t) => `- ${t.numer}${t.osoba ? ` – ${t.osoba}` : ''}${t.typ ? ` (${t.typ})` : ''}${t.zrodlo ? ` · od: ${t.zrodlo}` : ''}${t.weryfikacja ? ` · ${t.weryfikacja}` : ''}`).join('\n')}` : 'Telefony: brak',
      f.notatki ? `Notatki: ${f.notatki}` : '',
      f.historia.length ? `Historia:\n${f.historia.map((h) => `- ${h}`).join('\n')}` : '',
      zad.length ? `Otwarte zadania:\n${zad.map((z) => `- ${z.termin}${z.godzina ? ` ${z.godzina}` : ''} ${z.tytul}`).join('\n')}` : '',
      wyd.length ? `Spotkania:\n${wyd.map((w) => `- ${w.data} ${w.od}–${w.do} ${w.tytul}${w.miejsce ? ` (${w.miejsce})` : ''}`).join('\n')}` : '',
    ].filter(Boolean).join('\n');
  }
  return `Nie znalazłem w CRM: ${ref}. Użyj crm_search.`;
}

/** Podsumowanie CRM: liczby, etapy, zadania na dziś i zaległe. */
export async function crmStats(store, now = new Date()) {
  const list = sources(store.state);
  if (!list.length) return 'CRM nie jest jeszcze wgrany.';
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const lines = [];
  for (const src of list) {
    const data = await readData(store, src);
    const etapy = {};
    for (const f of data.firmy) etapy[f.etap || 'brak'] = (etapy[f.etap || 'brak'] || 0) + 1;
    const open = data.zadania.filter((z) => !z.zrobione);
    const late = open.filter((z) => z.termin && z.termin < today);
    const dzis = open.filter((z) => z.termin === today);
    const next = data.wydarzenia.filter((w) => w.data >= today).sort((a, b) => (a.data + a.od).localeCompare(b.data + b.od)).slice(0, 5);
    lines.push(
      `${src.name} (${src.kind === 'supabase' ? 'na żywo' : 'wgrany plik'}, stan z ${String(src.updatedAt || '').slice(0, 16).replace('T', ' ')})`,
      `Firmy/kontakty: ${data.firmy.length}, telefonów: ${src.counts?.telefony ?? 0}, z e-mailem: ${data.firmy.filter((f) => f.email).length}, „nie dzwonić”: ${data.firmy.filter((f) => f.nieDzwonic).length}`,
      `Etapy: ${Object.entries(etapy).map(([k, v]) => `${k} ${v}`).join(', ')}`,
      `Zadania: dziś ${dzis.length}, zaległe ${late.length}, otwarte razem ${open.length}`,
      ...dzis.slice(0, 8).map((z) => `- dziś: ${z.tytul}`),
      ...late.slice(0, 5).map((z) => `- zaległe (${z.termin}): ${z.tytul}`),
      next.length ? `Najbliższe spotkania:\n${next.map((w) => `- ${w.data} ${w.od} ${w.tytul}`).join('\n')}` : '',
    );
  }
  return lines.filter(Boolean).join('\n');
}

/** Krótki opis do kontekstu mózgu. */
export const crmOverview = (state) => {
  const list = sources(state);
  if (!list.length) return '(brak – szef może wgrać CRM w panelu → Klienci albo przysłać kopię/CSV w rozmowie)';
  return list.map((s) => `- ${s.name} [${s.kind === 'supabase' ? 'na żywo' : 'plik'}]: ${s.counts?.firmy ?? 0} firm/kontaktów, ${s.counts?.telefony ?? 0} telefonów${s.lastError ? ` (błąd: ${s.lastError})` : ''}`).join('\n');
};

/** Tylko do testów. */
export const _clearCache = () => cache.clear();
