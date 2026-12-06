// Parser poleceń po polsku. Działa bez AI: zamienia tekst w strukturę
// { type: 'task' | 'expense' | 'meeting' | 'reminder' | 'note' | 'command' | 'unknown', ... }.
// Wszystkie daty liczone w strefie procesu (na serwerze TZ=Europe/Warsaw).

const MIN = 60 * 1000;

/** Usuwa polskie znaki i zmienia na małe litery – tylko do dopasowań. */
export function fold(s) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l');
}

const WEEKDAYS = [
  ['niedziel', 'niedz', 'nd'],
  ['poniedzial', 'pon'],
  ['wtor', 'wt'],
  ['srod', 'sr'],
  ['czwart', 'czw'],
  ['piat', 'pt'],
  ['sobot', 'sob'],
];

export const CATEGORIES = {
  jedzenie: ['obiad', 'kolacj', 'sniadani', 'lunch', 'jedzeni', 'pizz', 'kebab', 'restaurac', 'kaw', 'burger', 'sushi', 'biedronk', 'lidl', 'zabk', 'spozywcz', 'zakupy', 'glovo', 'pyszne'],
  transport: ['paliw', 'benzyn', 'diesel', 'uber', 'bolt', 'taxi', 'taks', 'bilet', 'pkp', 'autobus', 'parking', 'myjni', 'orlen'],
  rachunki: ['prad', 'gaz', 'internet', 'telefon', 'czynsz', 'abonament', 'rachun', 'oplat', 'woda'],
  rozrywka: ['kino', 'netflix', 'spotify', 'gra ', 'gry', 'koncert', 'steam', 'impreza', 'piwo', 'bar'],
  zdrowie: ['apteka', 'aptece', 'lekarz', 'leki', 'silowni', 'dentyst', 'zdrowi'],
  dom: ['ikea', 'castorama', 'leroy', 'meble', 'remont', 'sprzatani'],
  ubrania: ['ubrani', 'buty', 'kurtk', 'spodni', 'koszul', 'zara', 'hm '],
};

export function categorize(desc) {
  const f = ` ${fold(desc)} `;
  for (const [cat, words] of Object.entries(CATEGORIES)) {
    if (words.some((w) => f.includes(w))) return cat;
  }
  return 'inne';
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/**
 * Wyciąga z tekstu określenie czasu („za 20 min”, „jutro 14:30”, „w piątek o 9”, „12.12 o 18”).
 * Zwraca { at: Date|null, rest: string } – rest to tekst bez wyciętych fragmentów.
 */
export function parseWhen(text, now = new Date(), { defaultHour = 9 } = {}) {
  // Tekst w NFC: wtedy fold() zachowuje długość, więc indeks dopasowania z wersji
  // „bez ogonków” można wyciąć z oryginału.
  let rest = ` ${text} `.normalize('NFC');
  const cut = (re) => {
    const m = fold(rest).match(re);
    if (!m) return null;
    rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
    return m;
  };

  // 1. Czas względny: „za 20 min”, „za 2 h”, „za godzinę”, „za pół godziny”
  let m = cut(/\sza\s+pol\s+godziny\b/);
  if (m) return { at: new Date(now.getTime() + 30 * MIN), rest: tidy(rest) };
  m = cut(/\sza\s+(\d+)\s*(min|minut[ay]?|m)\b/);
  if (m) return { at: new Date(now.getTime() + Number(m[1]) * MIN), rest: tidy(rest) };
  m = cut(/\sza\s+(\d+(?:[.,]5)?)\s*(h|godz\w*)\b/);
  if (m) return { at: new Date(now.getTime() + Number(m[1].replace(',', '.')) * 60 * MIN), rest: tidy(rest) };
  m = cut(/\sza\s+godzine\b/);
  if (m) return { at: new Date(now.getTime() + 60 * MIN), rest: tidy(rest) };

  // 2. Godzina: „14:30”, „o 14:30”, „o 9”, „o 9.15”, „godz. 18”
  let hour = null;
  let minute = 0;
  m = cut(/\s(?:o\s+|godz\.?\s*)?(\d{1,2}):(\d{2})\b/) ||
    cut(/\s(?:o|godz\.?)\s*(\d{1,2})(?:\.(\d{2}))?\b/);
  if (m) {
    const h = Number(m[1]);
    const mi = Number(m[2] || 0);
    if (h <= 23 && mi <= 59) {
      hour = h;
      minute = mi;
    }
  }

  // 3. Dzień
  let day = null;
  if ((m = cut(/\spojutrze\b/))) day = addDays(now, 2);
  else if ((m = cut(/\sjutro\b/))) day = addDays(now, 1);
  else if ((m = cut(/\s(dzis|dzisiaj)\b/))) day = startOfDay(now);
  else if ((m = cut(/\s(\d{4})-(\d{2})-(\d{2})\b/))) day = new Date(+m[1], +m[2] - 1, +m[3]);
  else if ((m = cut(/\s(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\b/)) && +m[2] >= 1 && +m[2] <= 12) {
    const y = m[3] ? +m[3] : now.getFullYear();
    day = new Date(y, +m[2] - 1, +m[1]);
    if (!m[3] && day < startOfDay(now)) day = new Date(y + 1, +m[2] - 1, +m[1]);
  } else {
    for (let wd = 0; wd < 7 && !day; wd++) {
      for (const stem of WEEKDAYS[wd]) {
        const re = new RegExp(`\\s(?:w|we)?\\s*${stem}\\w*\\b`);
        if (cut(re)) {
          let diff = (wd - now.getDay() + 7) % 7;
          if (diff === 0) diff = 7;
          day = addDays(now, diff);
          break;
        }
      }
    }
  }

  if (!day && hour === null) return { at: null, rest: tidy(rest) };

  if (!day) {
    // Sama godzina: dziś, a jeśli już minęła – jutro
    day = startOfDay(now);
    const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);
    if (candidate <= now) day = addDays(now, 1);
  }
  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour ?? defaultHour, hour === null ? 0 : minute);
  return { at, rest: tidy(rest) };
}

function tidy(s) {
  return s.replace(/\s+/g, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '').trim();
}

const AMOUNT_RE = /(\d+(?:[.,]\d{1,2})?)\s*(zł|zl|pln|złotych|zlotych)?/i;

/** Główna funkcja: tekst → polecenie. */
export function parse(input, now = new Date()) {
  const text = (input || '').normalize('NFC').trim();
  if (!text) return { type: 'unknown', text };

  // Komendy /xyz
  if (text.startsWith('/')) {
    const [cmdRaw, ...args] = text.slice(1).split(/\s+/);
    const name = fold(cmdRaw.split('@')[0]);
    return { type: 'command', name, args };
  }

  const f = fold(text);

  // Zadanie: „zadanie: kupić domenę”, „todo kupić mleko”
  let m = f.match(/^(zadanie|todo|do zrobienia)\s*[:\-]?\s+/);
  if (m) return { type: 'task', text: text.slice(m[0].length).trim() };

  // Notatka: „notatka: …”, „zapisz: …”, „zanotuj …”
  m = f.match(/^(notatka|notatk[ae]|zapisz|zanotuj)\s*[:\-]?\s+/);
  if (m) return { type: 'note', text: text.slice(m[0].length).trim() };

  // Wydatek: „wydatek 45 zł obiad”, „wydałem 30 na paliwo”, „-45 obiad”
  m = f.match(/^(wydatek|wydalem|wydalam|zaplacilem|zaplacilam|kupilem|kupilam)\s*[:\-]?\s*/);
  if (m) {
    const body = text.slice(m[0].length);
    const am = body.match(AMOUNT_RE);
    if (!am) return { type: 'expense', error: 'Nie widzę kwoty. Napisz np. „wydatek 45 zł obiad”.' };
    const amount = Number(am[1].replace(',', '.'));
    let desc = tidy((body.slice(0, am.index) + ' ' + body.slice(am.index + am[0].length)).replace(/^\s*na\s+/i, ' '));
    desc = desc.replace(/^na\s+/i, '');
    const business = /\b(biznes|firma|firmowy|firmowe|faktura)\b/.test(fold(body));
    desc = tidy(desc.replace(/\(?\b(biznes|firma|firmowy|firmowe)\b\)?/gi, ''));
    return { type: 'expense', amount, desc: desc || 'bez opisu', category: categorize(desc), business };
  }

  // Przypomnienie: „przypomnij za 20 min zadzwoń do mamy”, „przypomnij mi jutro o 9 o fakturze”
  m = f.match(/^(przypomnij|przypomnienie)\s*(mi)?\s*[:\-]?\s*/);
  if (m) {
    const { at, rest } = parseWhen(text.slice(m[0].length), now);
    const what = rest.replace(/^(o|że|ze|zebym|żebym)\s+/i, '');
    if (!at) return { type: 'reminder', error: 'Kiedy przypomnieć? Np. „przypomnij za 20 min …” albo „przypomnij jutro o 9 …”.' };
    if (at <= now) return { type: 'reminder', error: 'Ta godzina już minęła.' };
    return { type: 'reminder', at, text: what || 'przypomnienie' };
  }

  // Spotkanie: „spotkanie jutro 14:30 call z dostawcą”, „kalendarz: …”
  m = f.match(/^(spotkanie|kalendarz|wydarzenie|call)\s*[:\-]?\s*/);
  if (m) {
    const { at, rest } = parseWhen(text.slice(m[0].length), now);
    if (!at) return { type: 'meeting', error: 'Kiedy? Np. „spotkanie jutro 14:30 call z dostawcą”.' };
    return { type: 'meeting', at, text: rest || 'spotkanie' };
  }

  return { type: 'unknown', text };
}
