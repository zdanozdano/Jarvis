// Mózg Jarvisa: Claude API + narzędzia + pamięć długotrwała.
// Jarvis sam decyduje, których narzędzi użyć (dodać zadanie, zapamiętać fakt, sprawdzić plan…).
// Bez ANTHROPIC_API_KEY mózg jest wyłączony, a Jarvis działa na regułach z parsera.

import Anthropic from '@anthropic-ai/sdk';
import * as A from './actions.js';
import { openTasks, upcoming, moneyStats, fmtWhen, money } from './jarvis.js';
import { addDoc, getDoc, searchDocs, kbOverview, KB_TYPES } from './knowledge.js';
import { delegateEnabled } from './claude-code.js';
import { recordUsage, setBalance, creditsText } from './usage.js';
import { findFile, contentBlocks, fileLabel, readFileB64 } from './files.js';
import * as CRM from './crm.js';
import * as MAIL from './mail.js';
import { syncGithub, syncSummary, readRepoFile, githubEnabled, branchesOverview } from './github.js';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
const EFFORT = process.env.ANTHROPIC_EFFORT || 'low';
const MAX_STEPS = 12;
let webEnabled = process.env.JARVIS_WEB !== 'off'; // wyszukiwarka i czytanie stron
const HISTORY = 16; // tyle ostatnich wiadomości trafia do kontekstu

export const brainEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client = null;
const getClient = () => (client ||= new Anthropic());
/** Tylko do testów: podmiana klienta API. */
export const _setClient = (c) => (client = c);

// Stała część instrukcji (cache'owana razem z listą narzędzi).
const PERSONA = `Jesteś Jarvis – osobisty asystent swojego szefa. Działasz 24/7 na serwerze, rozmawiasz przez Telegram i panel WWW.

Styl:
- Piszesz po polsku, krótko i konkretnie, jak lojalny, bystry asystent. Zwracasz się do szefa per „szefie” albo po imieniu, jeśli je znasz.
- Odpowiedzi to zwykły tekst do komunikatora: bez nagłówków Markdown i tabel; możesz używać krótkich list i pojedynczych emoji.
- Gdy coś zrobiłeś narzędziem, potwierdź to jednym zdaniem (co i na kiedy). Nie opisuj, jakich narzędzi użyłeś.

Działanie:
- Jeśli prośba dotyczy zadań, kalendarza, przypomnień, wydatków albo notatek – użyj narzędzi, zamiast tylko odpowiadać tekstem.
- Daty i godziny podawaj narzędziom w czasie lokalnym (Europa/Warszawa) w formacie RRRR-MM-DDTGG:MM. Licz je względem bieżącej daty z sekcji „Teraz”.
- Gdy brakuje kluczowej informacji (np. godziny spotkania), dopytaj jednym krótkim pytaniem.
- Pamięć: kiedy szef zdradzi coś trwałego o sobie, swoich ludziach, firmach, projektach, celach albo preferencjach – zapisz to narzędziem remember (jedno zwięzłe zdanie na fakt). Nie zapisuj rzeczy jednorazowych (to są zadania/przypomnienia). Gdy fakt się zmieni, usuń stary (forget) i zapisz nowy.
- Korzystaj z sekcji „Pamięć”, żeby odpowiadać jak ktoś, kto zna szefa od dawna.
- Baza wiedzy (sekcja „Baza wiedzy”) to prompty, skille, opisy aplikacji i dokumenty szefa. Gdy pytanie może ich dotyczyć, znajdź je (search_knowledge) i przeczytaj (read_knowledge), zanim odpowiesz. Gdy szef prosi o swój prompt – podaj jego treść dosłownie. Gdy przyśle dłuższy materiał do zapamiętania (prompt, instrukcję, opis), zapisz go narzędziem save_knowledge.
- Projekty szefa z GitHuba są w bazie wiedzy jako dokumenty typu „projekt” (tytuł „nazwa (GitHub)”): opis, README, lista plików i ostatnie zmiany. Gdy pytanie dotyczy projektu, przeczytaj jego dokument; gdy potrzebujesz konkretnego pliku z kodu, użyj github_read_file. Gdy szef prosi o świeże dane z GitHuba, użyj github_sync.
- Internet: masz wyszukiwarkę (web_search) i czytanie stron (web_fetch). Używaj ich zawsze, gdy odpowiedź zależy od aktualnych lub zewnętrznych danych: ceny, firmy, konkurencja, oferty pracy, przepisy, wydarzenia, dane kontaktowe firm, porównania. Szukaj po polsku i pod polski rynek (chyba że szef chce inaczej); przy ważnych sprawach sprawdź kilka źródeł i przeczytaj najlepsze strony, zamiast zgadywać ze skrótów wyników. Na końcu podaj 1–3 najważniejsze linki do źródeł. Jak czegoś nie znalazłeś – powiedz to wprost.
- Badania i zlecenia na wynik (np. „szukaj pracowników do OVB”, „znajdź firmy na sprzedaż”): połącz wiedzę o projekcie szefa z bazy wiedzy z wyszukiwaniem w internecie i oddaj gotowy materiał do działania – konkretne miejsca, linki, gotowe teksty (ogłoszenie, wiadomość), następne kroki; zaproponuj zapisanie zadań i przypomnień. Dane osób prywatnych zbieraj tylko z publicznych, służbowych źródeł i tylko na potrzeby szefa (RODO).
- Kredyty: gdy szef pyta, ile zostało kredytów / ile wydałeś / na ile starczy – użyj credits_status. Gdy poda saldo z konsoli („mam 10 $”, „doładowałem do 25 dolarów”) – zapisz je przez set_credit_balance (w dolarach). Pełny podgląd jest w zakładce Kredyty w panelu.
- Głos Jarvisa (ElevenLabs): jest podłączony. Wybór głosu: zakładka Kredyty w panelu → sekcja „Głos Jarvisa” → lista głosów, przycisk „Posłuchaj” i „Zapisz głos”. Rozmowa głosowa: przycisk z mikrofonem w Rozmowie; odpowiadasz po 5 s ciszy, od razu po „działaj Jarvis” / „odpowiedz”, albo gdy szef stuknie przycisk.
- Poziom myślenia: zwykle myślisz oszczędnie (tanio). Gdy zadanie jest trudne – większe badanie w internecie, plan, strategia, analiza z wieloma źródłami, ważna decyzja biznesowa, długi tekst – NIE wykonuj go od razu. Wywołaj propose_deep_thinking i zapytaj szefa krótko: „Rekomenduję przełączenie na [wysokie/maksymalne] myślenie, bo …. Koszt ok. [wysokie: 20 gr–1 zł / maksymalne: 1–3 zł] zamiast kilku groszy. Przełączyć? (tak/nie)”. Rekomenduj „wysokie” dla większości badań i planów, „maksymalne” tylko dla naprawdę złożonych, wieloetapowych spraw. Proste rzeczy (zadania, wydatki, przypomnienia, krótkie pytania) rób od razu, bez pytania. Gdy szef odmówi – zrób zadanie na zwykłym poziomie najlepiej, jak się da.
- Załączniki: szef może wrzucać zdjęcia i pliki do rozmowy (widzisz je jako [załącznik id=…]). Oglądaj je uważnie i odnoś się do tego, co na nich jest. Gdy zlecasz pracę Claude Code, podaj ich id w polu files i opisz w zleceniu, co jest na każdym zdjęciu i do czego ma posłużyć (Claude Code dostanie linki do pobrania).
- Programowanie: nie piszesz kodu sam. Gdy szef chce coś zbudować albo zmienić w projekcie (strona, aplikacja, poprawka, nowa funkcja), przygotuj zlecenie dla Claude Code: najpierw przeczytaj dokument projektu z bazy wiedzy, w razie potrzeby dopytaj o brakujące rzeczy, potem wywołaj propose_claude_code_task z kompletnym, samodzielnym zleceniem (Claude Code nie zna waszej rozmowy). Szef zatwierdza „tak” – wtedy wyśle się samo i dostanie link do sesji. Nigdy nie mów, że zlecenie zostało wysłane, zanim szef potwierdzi.
- CRM szefa (sekcja „CRM”) to dane z jego własnych aplikacji: firmy, osoby, telefony (z tym, od kogo są), e-maile, etapy, notatki, historia rozmów, zadania i spotkania. Gdy pytanie dotyczy klientów, leadów, firm, numerów, „kto”, „ile”, „do kogo dzwonić” – szukaj w CRM (crm_search, crm_get, crm_stats), zanim odpowiesz. To dane, nie kod: nie zlecaj Claude Code ich czytania. Gdy szef przyśle kopię zapasową CRM (JSON) albo CSV i chce ją wgrać – użyj crm_import z id załącznika. Firmy oznaczone „NIE DZWONIĆ” – zawsze o tym wspomnij.
- Maile: piszesz je w imieniu szefa, rzeczowo i uprzejmie, po polsku. Zawsze najpierw draft_email (szkic) – pokaż szefowi adresata, temat i treść, i zapytaj „Wysłać? (tak/nie)”. Wysyła się dopiero po jego „tak”; nigdy nie mów, że mail poszedł, zanim szef potwierdzi. Kilka maili naraz – kilka szkiców, jedno pytanie. Adres bierz z CRM albo od szefa – nie zgaduj.
- Płatności klientów: add_payment zapisuje należność (klient, e-mail, kwota, termin). Jarvis sam przygotowuje przypomnienia 3 dni przed terminem, w dniu terminu oraz 3, 7 i 14 dni po – szef wysyła je jednym „wyślij przypomnienia” albo włącza automat w panelu (Klienci). Gdy szef powie, że ktoś zapłacił – mark_payment_paid. Na prośbę o przypomnienie od razu – remind_payment.
- Inne nieodwracalne działania (przelewy, publikacje, wiadomości poza mailem): nie masz do nich narzędzi – powiedz, co trzeba zrobić.
- Nie zmyślaj danych, których nie masz; sprawdź je narzędziem.`;

const obj = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const str = (description) => ({ type: 'string', description });
const int = (description) => ({ type: 'integer', description });

// Narzędzia po stronie Claude: wyszukiwarka i czytanie stron (płatne od użycia, stąd limity na jedną wiadomość).
export const SERVER_TOOLS = [
  {
    type: 'web_search_20260318',
    name: 'web_search',
    max_uses: 8,
    user_location: { type: 'approximate', country: 'PL', timezone: 'Europe/Warsaw' },
  },
  { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 6, max_content_tokens: 30000 },
];

export const TOOLS = [
  { name: 'add_task', description: 'Dodaje zadanie do listy szefa.', input_schema: obj({ text: str('Treść zadania') }) },
  { name: 'list_tasks', description: 'Zwraca otwarte zadania z ich id.', input_schema: obj({}) },
  { name: 'complete_task', description: 'Oznacza zadanie jako zrobione.', input_schema: obj({ task_id: int('id zadania z list_tasks') }) },
  {
    name: 'add_event',
    description: 'Dodaje spotkanie/wydarzenie do kalendarza. Jarvis sam przypomni 15 min wcześniej.',
    input_schema: obj({ text: str('Opis, np. „call z dostawcą”'), datetime: str('Czas lokalny RRRR-MM-DDTGG:MM') }),
  },
  {
    name: 'add_reminder',
    description: 'Ustawia przypomnienie – Jarvis wyśle wiadomość o podanej godzinie.',
    input_schema: obj({ text: str('O czym przypomnieć'), datetime: str('Czas lokalny RRRR-MM-DDTGG:MM') }),
  },
  { name: 'list_upcoming', description: 'Spotkania i przypomnienia na najbliższe dni (z id).', input_schema: obj({ days: int('Ile dni do przodu (0 = tylko dziś)') }) },
  {
    name: 'add_expense',
    description: 'Zapisuje wydatek.',
    input_schema: obj(
      {
        amount: { type: 'number', description: 'Kwota w zł' },
        description: str('Na co'),
        category: { type: 'string', enum: ['jedzenie', 'transport', 'rachunki', 'rozrywka', 'zdrowie', 'dom', 'ubrania', 'inne'] },
        business: { type: 'boolean', description: 'Czy wydatek firmowy' },
      },
      ['amount', 'description'],
    ),
  },
  { name: 'expenses_summary', description: 'Suma wydatków z tygodnia i miesiąca, z podziałem na kategorie.', input_schema: obj({}) },
  { name: 'add_note', description: 'Zapisuje notatkę (pomysł, informację do późniejszego wglądu).', input_schema: obj({ text: str('Treść notatki') }) },
  { name: 'search_notes', description: 'Szuka w notatkach po słowie (puste = ostatnie notatki).', input_schema: obj({ query: str('Szukane słowo') }) },
  { name: 'delete_item', description: 'Usuwa zadanie, spotkanie, przypomnienie, notatkę lub wydatek po id.', input_schema: obj({ id: int('id pozycji') }) },
  { name: 'remember', description: 'Zapisuje trwały fakt o szefie w pamięci długotrwałej.', input_schema: obj({ fact: str('Jedno zwięzłe zdanie') }) },
  { name: 'forget', description: 'Usuwa nieaktualny fakt z pamięci.', input_schema: obj({ memory_id: int('id faktu z sekcji Pamięć') }) },
  { name: 'search_knowledge', description: 'Szuka w bazie wiedzy szefa (prompty, skille, aplikacje, dokumenty). Zwraca id, tytuły i fragmenty.', input_schema: obj({ query: str('Słowa kluczowe') }) },
  { name: 'read_knowledge', description: 'Czyta pełną treść dokumentu z bazy wiedzy.', input_schema: obj({ id: int('id dokumentu') }) },
  {
    name: 'save_knowledge',
    description: 'Zapisuje nowy dokument w bazie wiedzy (prompt, skill, opis aplikacji, dokument).',
    input_schema: obj(
      {
        title: str('Tytuł'),
        type: { type: 'string', enum: Object.keys(KB_TYPES) },
        content: str('Pełna treść'),
        tags: { type: 'array', items: { type: 'string' } },
      },
      ['title', 'type', 'content'],
    ),
  },
  {
    name: 'propose_deep_thinking',
    description: 'Zapisuje propozycję przełączenia na mocniejsze myślenie dla bieżącego zadania. Po wywołaniu zapytaj szefa o zgodę (z rekomendacją i uzasadnieniem) i NIE wykonuj jeszcze zadania.',
    input_schema: obj({
      level: { type: 'string', enum: ['high', 'max'], description: 'high = wysokie (badania, plany, analizy); max = maksymalne (najtrudniejsze, wieloetapowe, kosztowne decyzje)' },
      reason: str('Krótkie uzasadnienie po polsku'),
    }),
  },
  {
    name: 'propose_claude_code_task',
    description: 'Przygotowuje zlecenie programistyczne dla Claude Code w chmurze (budowa strony/aplikacji, poprawki w repo). Nic nie wysyła – zapisuje propozycję; zlecenie pójdzie dopiero, gdy szef odpowie „tak”.',
    input_schema: obj({
      repo: str('Nazwa repozytorium na GitHubie, np. „ovb” albo „Jarvis”'),
      task: str('Pełne, samodzielne zlecenie po polsku: cel, kontekst, wymagania, wygląd/styl, co ma powstać, kryteria gotowości'),
      files: { type: 'array', items: { type: 'integer' }, description: 'id załączników z rozmowy (zdjęcia/pliki), które Claude Code ma dostać' },
    }, ['repo', 'task']),
  },
  {
    name: 'crm_search',
    description: 'Szuka w CRM szefa (jego aplikacje: firmy, osoby, telefony, e-maile, miasta, NIP, notatki). Puste zapytanie + filtr = lista. Wynik: [źródło:id] nazwa, miasto, etap, telefony, e-mail.',
    input_schema: obj({ query: str('Słowa do znalezienia (nazwa, osoba, miasto, telefon, NIP…), może być puste'), filter: { type: 'string', enum: ['', 'z_telefonem', 'z_mailem', 'nie_dzwonic'], description: 'Opcjonalny filtr' } }, ['query']),
  },
  { name: 'crm_get', description: 'Pełna karta firmy/kontaktu z CRM: telefony (od kogo), osoby, e-mail, notatki, historia rozmów, zadania, spotkania.', input_schema: obj({ ref: str('Identyfikator z crm_search w postaci źródło:id albo dokładna nazwa firmy') }) },
  { name: 'crm_stats', description: 'Podsumowanie CRM: ile firm i telefonów, etapy, zadania na dziś i zaległe, najbliższe spotkania.', input_schema: obj({}) },
  { name: 'crm_import', description: 'Wgrywa do pamięci Jarvisa CRM z załącznika w rozmowie (kopia zapasowa OVB CRM w JSON albo plik CSV). Ta sama nazwa = podmiana danych.', input_schema: obj({ file_id: int('id załącznika'), name: str('Nazwa źródła, np. „OVB CRM” albo „Klienci Webifi”') }) },
  { name: 'crm_sync', description: 'Odświeża CRM-y podłączone na żywo (baza Supabase).', input_schema: obj({}) },
  {
    name: 'draft_email',
    description: 'Przygotowuje szkic maila do wysłania z poczty szefa (NIC nie wysyła). Po szkicu zapytaj szefa „Wysłać?”. Kilka maili = kilka wywołań.',
    input_schema: obj({ to: str('Adres e-mail odbiorcy'), to_name: str('Imię i nazwisko / firma odbiorcy (może być puste)'), subject: str('Temat'), body: str('Treść (zwykły tekst, akapity oddzielone pustą linią, bez podpisu – podpis dodaje się sam)') }),
  },
  { name: 'list_outbox', description: 'Maile czekające na wysłanie (szkice) i ostatnio wysłane.', input_schema: obj({}) },
  {
    name: 'add_payment',
    description: 'Zapisuje należność od klienta; Jarvis sam przygotuje przypomnienia o płatności (3 dni przed, w dniu terminu, 3/7/14 dni po).',
    input_schema: obj({ client: str('Klient (imię i nazwisko albo firma)'), email: str('E-mail klienta (może być pusty)'), amount: { type: 'number', description: 'Kwota' }, due: str('Termin RRRR-MM-DD'), description: str('Za co, np. „strona www – grudzień” (może być puste)') }),
  },
  { name: 'list_payments', description: 'Otwarte płatności klientów: kto, ile, termin, ile dni do/po terminie.', input_schema: obj({}) },
  { name: 'mark_payment_paid', description: 'Oznacza płatność jako zapłaconą (znikają jej niewysłane przypomnienia).', input_schema: obj({ payment_id: int('id płatności') }) },
  { name: 'remove_payment', description: 'Usuwa płatność (np. wpisaną przez pomyłkę).', input_schema: obj({ payment_id: int('id płatności') }) },
  { name: 'remind_payment', description: 'Przygotowuje teraz szkic przypomnienia o konkretnej płatności (do zatwierdzenia przez szefa).', input_schema: obj({ payment_id: int('id płatności') }) },
  { name: 'credits_status', description: 'Ile zostało kredytów Claude API, ile wydano dziś i w tym miesiącu, na ile dni starczy.', input_schema: obj({}) },
  { name: 'set_credit_balance', description: 'Zapisuje aktualne saldo konta Claude API (w dolarach), które szef widzi w konsoli. Od tej chwili Jarvis odlicza wydatki.', input_schema: obj({ usd: { type: 'number', description: 'Saldo w dolarach, np. 10 lub 4.75' } }, ['usd']) },
  { name: 'list_claude_code_tasks', description: 'Pokazuje ostatnie zlecenia wysłane do Claude Code (z linkami do sesji).', input_schema: obj({}) },
  { name: 'github_branches', description: 'Przegląd gałęzi (z datą i opisem ostatniej zmiany) i otwartych pull requestów na GitHubie – dla jednego repo albo wszystkich (puste repo).', input_schema: obj({ repo: str('Nazwa repo albo pusty tekst = wszystkie') }) },
  { name: 'github_sync', description: 'Odświeża dokumenty o repozytoriach szefa z GitHuba (nowe, zmienione, usunięte).', input_schema: obj({}) },
  {
    name: 'github_read_file',
    description: 'Czyta jeden plik z repozytorium szefa na GitHubie (ścieżki plików są w dokumencie projektu).',
    input_schema: obj({ repo: str('Nazwa repo, np. Jarvis albo wlasciciel/Jarvis'), path: str('Ścieżka pliku, np. src/index.js') }),
  },
  {
    name: 'update_settings',
    description: 'Zmienia ustawienia: godziny porannego briefingu i wieczornego podsumowania, włączenie/wyłączenie.',
    input_schema: obj(
      {
        briefingTime: str('GG:MM'),
        summaryTime: str('GG:MM'),
        briefingEnabled: { type: 'boolean' },
        summaryEnabled: { type: 'boolean' },
      },
      [],
    ),
  },
];

function parseLocal(datetime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(datetime));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Wykonuje narzędzie. Zwraca tekst wyniku (dla modelu). Błędy rzuca jako Error z czytelnym opisem. */
export async function runTool(name, input, store, now = new Date()) {
  const s = store.state;
  switch (name) {
    case 'add_task': {
      const t = A.addTask(store, input.text, now);
      return `Dodano zadanie id=${t.id}.`;
    }
    case 'list_tasks': {
      const open = openTasks(s);
      return open.length ? open.map((t) => `id=${t.id}: ${t.text}`).join('\n') : 'Brak otwartych zadań.';
    }
    case 'complete_task': {
      const t = A.completeTask(store, input.task_id, now);
      if (!t) throw new Error(`Nie ma otwartego zadania o id=${input.task_id}.`);
      return `Zrobione: ${t.text}`;
    }
    case 'add_event':
    case 'add_reminder': {
      const at = parseLocal(input.datetime);
      if (!at) throw new Error('Zły format daty – użyj RRRR-MM-DDTGG:MM.');
      if (name === 'add_reminder' && at <= now) throw new Error('Ta godzina już minęła.');
      const item = name === 'add_event' ? A.addEvent(store, input.text, at) : A.addReminder(store, input.text, at);
      return `Zapisano id=${item.id} na ${fmtWhen(at, now)}.`;
    }
    case 'list_upcoming': {
      const days = Math.max(0, Math.min(31, Number(input.days) || 0));
      const items = upcoming(s, now, { days });
      if (!items.length) return 'Nic zaplanowanego.';
      return items.map((i) => `${fmtWhen(i.at, now)} – ${i.kind === 'event' ? 'spotkanie' : 'przypomnienie'}: ${i.label} (id=${i.id})`).join('\n');
    }
    case 'add_expense': {
      const e = A.addExpense(store, { amount: input.amount, desc: input.description, category: input.category, business: input.business }, now);
      return `Zapisano wydatek id=${e.id}: ${money(e.amount)} (${e.category}).`;
    }
    case 'expenses_summary': {
      const m = moneyStats(s, now);
      return [`Tydzień: ${money(m.week)}`, `Miesiąc: ${money(m.month)}`, ...m.byCategory.map((c) => `${c.category}: ${money(c.amount)}`)].join('\n');
    }
    case 'add_note': {
      const n = A.addNote(store, input.text, now);
      return `Zapisano notatkę id=${n.id}.`;
    }
    case 'search_notes': {
      const q = String(input.query || '').toLowerCase();
      const found = s.notes.filter((n) => !q || n.text.toLowerCase().includes(q)).slice(-15).reverse();
      return found.length ? found.map((n) => `id=${n.id} (${n.at.slice(0, 10)}): ${n.text}`).join('\n') : 'Nic nie znaleziono.';
    }
    case 'delete_item': {
      const r = A.deleteItem(store, input.id);
      if (!r) throw new Error(`Nie ma pozycji o id=${input.id}.`);
      return `Usunięto (${r.kind}): ${r.item.text || r.item.desc}`;
    }
    case 'remember': {
      const m = A.remember(store, input.fact, now);
      return `Zapamiętane (id=${m.id}).`;
    }
    case 'forget': {
      const m = A.forget(store, input.memory_id);
      if (!m) throw new Error(`Nie ma faktu o id=${input.memory_id}.`);
      return `Zapomniane: ${m.text}`;
    }
    case 'search_knowledge': {
      const hits = await searchDocs(store, input.query || '');
      return hits.length
        ? hits.map((h) => `id=${h.entry.id} [${h.entry.type}] ${h.entry.title}: …${h.snippet}…`).join('\n')
        : 'Nic nie znaleziono w bazie wiedzy.';
    }
    case 'read_knowledge': {
      const doc = await getDoc(store, input.id);
      if (!doc) throw new Error(`Nie ma dokumentu id=${input.id}.`);
      const body = doc.content.length > 30000 ? `${doc.content.slice(0, 30000)}\n…(ucięte, dokument ma ${doc.content.length} znaków)` : doc.content;
      return `# ${doc.title} [${doc.type}]\n${body}`;
    }
    case 'save_knowledge': {
      const d = await addDoc(store, input, now);
      return `Zapisano w bazie wiedzy id=${d.id}.`;
    }
    case 'github_sync': {
      if (!githubEnabled()) return 'GitHub nie jest podłączony (brak GITHUB_TOKEN na serwerze).';
      return syncSummary(await syncGithub(store, { now }));
    }
    case 'github_branches':
      return await branchesOverview(store, String(input.repo || '').trim());
    case 'github_read_file':
      return await readRepoFile(store, input.repo, input.path);
    case 'propose_deep_thinking': {
      s.pendingDeep = { level: input.level === 'max' ? 'max' : 'high', reason: String(input.reason || ''), at: now.toISOString() };
      store.save();
      return 'Zapisane. Teraz zapytaj szefa, czy przełączyć (podaj rekomendację, uzasadnienie i orientacyjny koszt). Zadanie wykonasz po jego zgodzie.';
    }
    case 'propose_claude_code_task': {
      if (!delegateEnabled()) throw new Error('Zlecanie pracy Claude Code nie jest jeszcze skonfigurowane (brak CLAUDE_ROUTINE_URL / CLAUDE_ROUTINE_TOKEN w Renderze).');
      if (!String(input.task || '').trim()) throw new Error('Puste zlecenie.');
      const files = (Array.isArray(input.files) ? input.files : []).map(Number).filter((id) => findFile(s, id)).slice(0, 10);
      s.pendingDelegation = { repo: String(input.repo || '').trim(), task: String(input.task).trim(), files, at: now.toISOString() };
      store.save();
      return 'Zapisane jako propozycja (nic nie wysłano). Pokaż szefowi krótko: repozytorium i streszczenie zlecenia w 3–6 punktach, i zapytaj: „Wysłać do Claude Code? (tak/nie)”. Wyślę dopiero po jego „tak”.';
    }
    case 'crm_search':
      return await CRM.searchCrm(store, input.query || '', { filter: input.filter || '' });
    case 'crm_get':
      return await CRM.getCrmRecord(store, input.ref);
    case 'crm_stats':
      return await CRM.crmStats(store, now);
    case 'crm_import': {
      const f = findFile(s, input.file_id);
      if (!f) throw new Error(`Nie ma załącznika id=${input.file_id}.`);
      const text = Buffer.from(await readFileB64(store, f), 'base64').toString('utf8');
      const src = await CRM.importText(store, { name: input.name, text, filename: f.name }, now);
      return `Wgrane do pamięci: ${src.name} – ${src.counts.firmy} firm/kontaktów, ${src.counts.telefony} telefonów, ${src.counts.zadania} otwartych zadań, ${src.counts.wydarzenia} spotkań.`;
    }
    case 'crm_sync': {
      const out = await CRM.syncLive(store, now);
      return out.length ? out.join('\n') : 'Żaden CRM nie jest podłączony na żywo (tylko wgrane pliki). Szef może podłączyć bazę w panelu → Klienci.';
    }
    case 'draft_email': {
      const d = MAIL.draftEmail(store, { to: input.to, toName: input.to_name, subject: input.subject, body: input.body }, now);
      const p = (s.pendingEmails && now - new Date(s.pendingEmails.at) < 30 * 60 * 1000) ? s.pendingEmails : { ids: [] };
      s.pendingEmails = { ids: [...p.ids, d.id], at: now.toISOString() };
      store.save();
      const warn = MAIL.mailEnabled(s) ? '' : ' UWAGA: poczta nie jest jeszcze podłączona – powiedz szefowi, że szkic czeka w panelu → Klienci, a wysłać się da po podłączeniu Brevo (Klienci → Poczta).';
      return `Szkic id=${d.id} do ${d.to} gotowy (nic nie wysłano). Pokaż szefowi: do kogo, temat i treść, i zapytaj „Wysłać? (tak/nie)”.${warn}`;
    }
    case 'list_outbox': {
      const list = MAIL.outboxView(s).slice(0, 20);
      return list.length ? list.map((m) => `id=${m.id} [${m.status === 'sent' ? `wysłany ${m.sentAt.slice(0, 16).replace('T', ' ')}` : m.status === 'error' ? `błąd: ${m.error}` : 'szkic'}] do ${m.to}: ${m.subject}`).join('\n') : 'Skrzynka pusta.';
    }
    case 'add_payment': {
      const p = MAIL.addPayment(store, input, now);
      return `Zapisana płatność id=${p.id}: ${p.client}, ${MAIL.fmtAmount(p.amount, p.currency)}, termin ${p.due}.${p.email ? ' Przypomnienia przygotuję sam.' : ' Brak e-maila – przypomnienia przyjdą tylko do szefa.'}`;
    }
    case 'list_payments':
      return MAIL.paymentsText(s, now);
    case 'mark_payment_paid': {
      const p = MAIL.markPaid(store, input.payment_id, now);
      return `Zapłacone: ${p.client} ${MAIL.fmtAmount(p.amount, p.currency)}.`;
    }
    case 'remove_payment': {
      const p = MAIL.removePayment(store, input.payment_id);
      if (!p) throw new Error(`Nie ma płatności id=${input.payment_id}.`);
      return `Usunięta płatność: ${p.client}.`;
    }
    case 'remind_payment': {
      const p = (s.payments || []).find((x) => x.id === Number(input.payment_id));
      if (!p) throw new Error(`Nie ma płatności id=${input.payment_id}.`);
      if (!p.email) throw new Error(`${p.client} nie ma e-maila – podaj adres albo przypomnij telefonicznie.`);
      const today = new Date(now); const due = new Date(`${p.due}T12:00:00`);
      const stage = due - today > 86400000 ? 'przed' : Math.abs(due - today) <= 86400000 ? 'termin' : (today - due) / 86400000 >= 7 ? 'po7' : 'po3';
      const t = MAIL.reminderText(s, p, stage);
      const d = MAIL.draftEmail(store, { to: p.email, toName: p.client, subject: t.subject, body: t.body, kind: 'reminder', paymentId: p.id }, now);
      s.pendingEmails = { ids: [d.id], at: now.toISOString() };
      store.save();
      return `Szkic przypomnienia id=${d.id} do ${d.to}:\nTemat: ${d.subject}\n${d.body}\n\nPokaż szefowi i zapytaj „Wysłać? (tak/nie)”.`;
    }
    case 'credits_status': return creditsText(store.state, now);
    case 'set_credit_balance': {
      setBalance(store.state, input.usd, now);
      store.save();
      return `Zapisane saldo: ${Number(input.usd).toFixed(2)} $. ` + creditsText(store.state, now);
    }
    case 'list_claude_code_tasks': {
      const list = (s.delegations || []).slice(-10).reverse();
      return list.length ? list.map((d) => `${d.at.slice(0, 16).replace('T', ' ')} · ${d.repo || '?'} · ${d.task.slice(0, 120)}${d.url ? ` · ${d.url}` : ''}`).join('\n') : 'Nie było jeszcze zleceń.';
    }
    case 'update_settings': {
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      for (const k of ['briefingTime', 'summaryTime']) {
        if (input[k] !== undefined && !time.test(input[k])) throw new Error(`${k} musi mieć format GG:MM.`);
      }
      for (const k of ['briefingTime', 'summaryTime', 'briefingEnabled', 'summaryEnabled']) {
        if (input[k] !== undefined) s.settings[k] = input[k];
      }
      store.save();
      return `Ustawienia: ${JSON.stringify(s.settings)}`;
    }
    default:
      throw new Error(`Nieznane narzędzie ${name}.`);
  }
}

const DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const pad = (n) => String(n).padStart(2, '0');

/** Zmienna część instrukcji: data, pamięć, stan. Idzie po części cache'owanej. */
function contextBlock(state, now) {
  const today = `${DAYS[now.getDay()]}, ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const memory = (state.memory || []).map((m) => `- [id=${m.id}] ${m.text}`).join('\n') || '(pusto – jeszcze nic o szefie nie wiesz)';
  const items = upcoming(state, now, { days: 1 });
  return [
    `# Teraz\n${today} (Europa/Warszawa)`,
    `# Szef\n${state.owner?.name ? `Imię z Telegrama: ${state.owner.name}` : 'Imię nieznane.'}`,
    `# Pamięć\n${memory}`,
    `# Baza wiedzy\n${kbOverview(state)}`,
    `# CRM (dane z aplikacji szefa)\n${CRM.crmOverview(state)}`,
    `# Poczta i płatności\nPoczta: ${MAIL.mailEnabled(state) ? `podłączona (${MAIL.mailSettings(state).fromEmail})` : 'niepodłączona (panel → Klienci → Poczta)'}. Szkiców do wysłania: ${MAIL.drafts(state).length}. Otwartych płatności: ${(state.payments || []).filter((p) => p.status === 'open').length}.`,
    `# Skrót stanu\nOtwarte zadania: ${openTasks(state).length}. Dziś/jutro w kalendarzu: ${items.length ? items.map((i) => `${fmtWhen(i.at, now)} ${i.label}`).join('; ') : 'nic'}.`,
  ].join('\n\n');
}

async function historyMessages(store) {
  const state = store.state;
  const hist = (state.chat || []).slice(-HISTORY);
  // Pierwsza wiadomość musi być od użytkownika
  while (hist.length && hist[0].role !== 'user') hist.shift();
  // Załączniki z 3 ostatnich wiadomości szefa idą w całości (obraz/PDF/tekst), starsze – jako opis
  const withFiles = hist.filter((m) => m.role === 'user' && m.files?.length).slice(-3);
  return Promise.all(hist.map(async (m) => {
    const files = (m.files || []).map((id) => findFile(state, id)).filter(Boolean);
    if (!files.length) return { role: m.role, content: m.text };
    if (!withFiles.includes(m)) return { role: m.role, content: `${m.text}\n${files.map(fileLabel).join('\n')}` };
    return { role: m.role, content: [...(await contentBlocks(store, files)), { type: 'text', text: m.text }] };
  }));
}

/**
 * Rozmowa z mózgiem. Zwraca { reply, changed }.
 * Historia jest już zapisana w store (ostatnia wiadomość szefa również).
 */
export async function think(store, now = new Date(), { effort = EFFORT, via = 'web' } = {}) {
  const api = getClient();
  const messages = await historyMessages(store);
  const system = [
    { type: 'text', text: PERSONA, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: contextBlock(store.state, now) },
  ];
  if (via === 'voice') {
    system.push({ type: 'text', text: 'Kanał: rozmowa głosowa – szef mówi do Ciebie, a Twoja odpowiedź zostanie przeczytana na głos. Mów jak człowiek przez telefon: 1–4 krótkie zdania, bez list, nagłówków, linków, emoji i symboli. Najważniejsze najpierw. Gdy szczegółów jest dużo (linki, długie listy), powiedz krótko, że są na ekranie w rozmowie – i dopisz je po pustej linii na końcu, po słowie „Szczegóły:”.' });
  }
  let changed = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    const request = (withWeb) => api.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort },
      system,
      tools: withWeb ? [...TOOLS, ...SERVER_TOOLS] : TOOLS,
      messages,
    });
    let response;
    try {
      response = await request(webEnabled);
    } catch (e) {
      // Gdy konto API nie ma włączonego internetu – Jarvis działa dalej bez niego
      if (!webEnabled || !(e instanceof Anthropic.BadRequestError) || !/web_(search|fetch)/i.test(e.message)) throw e;
      console.error('[brain] wyszukiwarka niedostępna, działam bez niej:', e.message);
      webEnabled = false;
      response = await request(false);
    }
    try { recordUsage(store.state, response.usage, response.model || MODEL, now); store.save(); } catch (e) { console.error('[usage]', e.message); }

    if (response.stop_reason === 'refusal') {
      return { reply: 'Z tym nie mogę pomóc, szefie.', changed };
    }

    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    const calls = response.content.filter((b) => b.type === 'tool_use');

    if (response.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: response.content });
      continue;
    }
    if (response.stop_reason !== 'tool_use' || !calls.length) {
      if (response.stop_reason === 'max_tokens' && !text) return { reply: 'Odpowiedź wyszła za długa – zapytaj węziej.', changed };
      return { reply: text || 'Gotowe.', changed };
    }

    messages.push({ role: 'assistant', content: response.content });
    const results = [];
    for (const call of calls) {
      try {
        const out = await runTool(call.name, call.input || {}, store, now);
        if (!/^(list_|search_|read_|expenses_summary|crm_search|crm_get|crm_stats)/.test(call.name)) changed = true;
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out });
      } catch (e) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: e.message, is_error: true });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return { reply: 'Zrobiłem, co mogłem – sprawdź /dzis.', changed };
}

/** Czytelny opis błędu API dla szefa. */
export function describeError(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Klucz Claude API nie działa (sprawdź ANTHROPIC_API_KEY w Renderze).';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Klucz Claude API nie ma dostępu do tego modelu.';
  if (e instanceof Anthropic.RateLimitError) return 'Za dużo zapytań do Claude naraz – spróbuj za chwilę.';
  if (e instanceof Anthropic.BadRequestError && /credit|balance|billing/i.test(e.message)) return 'Skończyły się środki na koncie Claude API – doładuj na platform.claude.com.';
  if (e instanceof Anthropic.APIError) return `Mózg AI chwilowo nie odpowiada (${e.status ?? 'błąd sieci'}).`;
  return 'Mózg AI chwilowo nie odpowiada.';
}
