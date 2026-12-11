import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../server/store.js';
import * as CRM from '../server/crm.js';
import * as MAIL from '../server/mail.js';
import * as Files from '../server/files.js';
import { _setClient, runTool } from '../server/brain.js';
import { handle } from '../server/jarvis.js';
import { tick } from '../server/scheduler.js';

const NOW = new Date(2026, 11, 11, 10, 0);
const fresh = async () => { CRM._clearCache(); const s = new Store(new MemoryBackend()); await s.load(); return s; };

const OVB = {
  spolki: [
    {
      id: 's1', nazwa: 'Kowal-Bud sp. z o.o.', miasto: 'Kraków', nip: '6761234567', krs: '0000123456', email: 'biuro@kowalbud.pl', etap: 'rozmowa', score: 82,
      telefony: [{ id: 't1', numer: '+48 600 100 200', typ: 'komorka-decydent', osoba: 'Jan Kowalski', zrodlo: 'polecenie: Tomek W.', weryfikacja: 'potwierdzony' }],
      zarzad: [{ imiona: 'Jan', nazwisko: 'Kowalski', funkcja: 'Prezes' }], historia: [{ data: '2026-12-01', typ: 'telefon', tresc: 'Zainteresowany, oddzwonić' }],
      notatki: 'Ma 3 auta w leasingu', nieDzwonic: false, surowyOdpis: { duzo: 'x'.repeat(5000) },
    },
    { id: 's2', nazwa: 'Mleczarnia Wieliczka S.A.', miasto: 'Wieliczka', telefony: [], zarzad: [], historia: [], nieDzwonic: true, etap: 'wejscie' },
    { id: 'demo1', nazwa: 'Demo', demo: true, telefony: [], zarzad: [], historia: [] },
  ],
  zadania: [{ id: 'z1', spolkaId: 's1', tytul: 'Telefon do Kowalskiego', termin: '2026-12-11', typ: 'telefon', zrobione: false }],
  wydarzenia: [{ id: 'w1', spolkaId: 's1', tytul: 'Spotkanie Kowal-Bud', data: '2026-12-15', godzinaOd: '10:00', godzinaDo: '11:00' }],
  ustawienia: {},
};

test('kopia OVB CRM trafia do pamięci: szukanie, karta, statystyki', async () => {
  const store = await fresh();
  const src = await CRM.importText(store, { name: 'OVB CRM', text: JSON.stringify(OVB) }, NOW);
  assert.deepEqual(src.counts, { firmy: 2, telefony: 1, zadania: 1, wydarzenia: 1 });
  assert.match(await CRM.searchCrm(store, 'kowalski'), /Kowal-Bud.*Kraków.*600 100 200 \(Jan Kowalski\).*biuro@kowalbud\.pl/);
  assert.match(await CRM.searchCrm(store, '600100200'), /Kowal-Bud/);
  assert.match(await CRM.searchCrm(store, '', { filter: 'nie_dzwonic' }), /Mleczarnia.*NIE DZWONIĆ/);
  assert.equal(await CRM.searchCrm(store, 'demo'), 'Nic nie znaleziono w CRM.');
  const card = await CRM.getCrmRecord(store, `${src.id}:s1`);
  assert.match(card, /od: polecenie: Tomek W\./);
  assert.match(card, /Prezes/);
  assert.match(card, /Zainteresowany, oddzwonić/);
  assert.match(card, /2026-12-15 10:00–11:00 Spotkanie/);
  assert.doesNotMatch(JSON.stringify(await CRM.readData(store, src)), /xxxxx/); // surowe odpisy KRS nie trafiają do pamięci
  assert.match(await CRM.crmStats(store, NOW), /Zadania: dziś 1/);
  // ponowny import tej samej nazwy podmienia dane, a stare kawałki znikają
  const chunks = src.chunks.slice();
  await CRM.importText(store, { name: 'ovb crm', text: JSON.stringify({ ...OVB, spolki: OVB.spolki.slice(1) }) }, NOW);
  assert.equal(CRM.sources(store.state).length, 1);
  assert.equal(CRM.sources(store.state)[0].counts.firmy, 1);
  for (const c of chunks) assert.equal(await store.getDoc(c), null);
  CRM._clearCache();
  assert.match(await CRM.searchCrm(store, 'mleczarnia'), /Mleczarnia/); // odczyt z magazynu po restarcie
});

test('CSV z dowolnego arkusza', async () => {
  const store = await fresh();
  const csv = 'Imię;Nazwisko;Telefon;E-mail;Miasto;Od kogo;Kwota\n"Anna";Nowak;600 200 300;anna@x.pl;Kraków;post FB;1200\nPiotr;Zieliński;;;Wieliczka;;\n';
  const src = await CRM.importText(store, { name: 'Rekrutacja', text: csv }, NOW);
  assert.equal(src.kind, 'csv');
  assert.equal(src.counts.firmy, 2);
  const hit = await CRM.searchCrm(store, 'anna');
  assert.match(hit, /Anna Nowak.*600 200 300 \(Anna Nowak\).*anna@x\.pl/);
  assert.match(await CRM.getCrmRecord(store, `${src.id}:csv-1`), /od: post FB[\s\S]*Kwota: 1200/);
  await assert.rejects(() => CRM.importText(store, { name: 'x', text: 'a,b\n1,2' }), /Nie rozpoznaję kolumn/);
  await assert.rejects(() => CRM.importText(store, { name: 'x', text: '{"cos":1}' }), /kopię OVB CRM/);
});

test('Supabase na żywo: tylko odczyt, klucz w sekretach, odświeżanie', async () => {
  const store = await fresh();
  const calls = [];
  CRM._setFetch(async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200, json: async () => [{ dane: OVB }] }; });
  await assert.rejects(() => CRM.connectSupabase(store, { url: 'https://zly.example.com', key: 'k'.repeat(40) }), /supabase\.co/);
  const src = await CRM.connectSupabase(store, { url: 'https://abc.supabase.co/', key: 'service-' + 'k'.repeat(40), table: 'dane_aplikacji' }, NOW);
  assert.equal(calls.at(-1).url, 'https://abc.supabase.co/rest/v1/dane_aplikacji?select=dane&limit=20');
  assert.equal(calls.at(-1).opts.method, undefined); // GET
  assert.equal(store.state.secrets.crm[src.id].length, 48);
  assert.ok(!JSON.stringify(CRM.sourcesView(store.state)).includes('kkkk'));
  CRM._setFetch(async () => ({ ok: false, status: 401, json: async () => ({}) }));
  const out = await CRM.syncLive(store, NOW);
  assert.match(out[0], /odrzucił klucz/);
  assert.match(src.lastError, /odrzucił klucz/);
  assert.match(await CRM.searchCrm(store, 'kowal'), /Kowal-Bud/); // stare dane zostają
  CRM._setFetch((...a) => fetch(...a));
});

test('mail: szkic → „tak” → wysyłka przez Brevo; bez zgody nic nie wychodzi', async () => {
  const store = await fresh();
  const sent = [];
  MAIL._setFetch(async (url, opts) => { sent.push({ url, body: JSON.parse(opts.body), key: opts.headers['api-key'] }); return { ok: true, status: 201, json: async () => ({}) }; });
  assert.throws(() => MAIL.saveMailSettings(store, { apiKey: 'zly' }), /xkeysib/);
  MAIL.saveMailSettings(store, { apiKey: 'xkeysib-' + 'a'.repeat(30), fromEmail: 'szef@firma.pl', fromName: 'Szymon', signature: 'Szymon · 600 000 000' });
  assert.ok(!JSON.stringify(MAIL.mailView(store.state)).includes('xkeysib'));
  let n = 0;
  _setClient({ beta: { messages: { create: async () => {
    n++;
    if (n === 1) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'a', name: 'draft_email', input: { to: 'biuro@kowalbud.pl', to_name: 'Jan Kowalski', subject: 'Spotkanie', body: 'Dzień dobry,\n\npotwierdzam spotkanie.' } }] };
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Wysłać? (tak/nie)' }] };
  } } } });
  await handle('napisz maila do Kowalskiego', store, NOW, { useBrain: true });
  assert.equal(sent.length, 0);
  assert.equal(MAIL.drafts(store.state).length, 1);
  assert.match(MAIL.drafts(store.state)[0].body, /Szymon · 600 000 000$/);
  const r = await handle('tak', store, new Date(NOW.getTime() + 60000), { useBrain: true });
  assert.match(r.reply, /Wysłane \(1\): biuro@kowalbud\.pl/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.deepEqual(sent[0].body.sender, { email: 'szef@firma.pl', name: 'Szymon' });
  assert.deepEqual(sent[0].body.to, [{ email: 'biuro@kowalbud.pl', name: 'Jan Kowalski' }]);
  assert.match(sent[0].body.htmlContent, /<p>potwierdzam spotkanie\.<\/p>/);
  // drugi szkic, ale odpowiedź „nie” – nic nie wychodzi, szkic zostaje w panelu
  n = 0;
  await handle('napisz jeszcze raz', store, NOW, { useBrain: true });
  await handle('nie, poczekaj', store, NOW, { useBrain: true });
  assert.equal(sent.length, 1);
  assert.equal(MAIL.drafts(store.state).length, 1);
  MAIL._setFetch((...a) => fetch(...a));
});

test('płatności: przypomnienia w dobre dni, „wyślij przypomnienia”, zapłacone kasuje szkice', async () => {
  const store = await fresh();
  const sent = [];
  MAIL._setFetch(async (url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, status: 201, json: async () => ({}) }; });
  MAIL.saveMailSettings(store, { apiKey: 'xkeysib-' + 'b'.repeat(30), fromEmail: 'szef@firma.pl', fromName: 'Szymon' });
  const p = MAIL.addPayment(store, { client: 'Biuro Podróży Sun', email: 'sun@biuro.pl', amount: '1200,50', due: '2026-12-14', description: 'strona www – grudzień' }, NOW);
  MAIL.addPayment(store, { client: 'Pan Bez Maila', amount: 300, due: '2026-12-11' }, NOW);
  assert.throws(() => MAIL.addPayment(store, { client: 'X', amount: 0, due: '2026-12-01' }), /większa od zera/);
  store.state.settings.briefingEnabled = false;
  store.state.settings.summaryEnabled = false;
  const notes = [];
  const at9 = new Date(2026, 11, 11, 9, 5);
  await tick(store, async (t) => notes.push(t), at9);
  assert.match(notes.join('\n'), /Przygotowałem 1 przypomnienie o płatności: Biuro Podróży Sun/);
  assert.match(notes.join('\n'), /Pan Bez Maila 300 zł/);
  const d = MAIL.drafts(store.state)[0];
  assert.match(d.body, /14\.12\.2026 mija termin płatności 1\s?200,50 zł za strona www – grudzień/);
  // drugi raz tego samego dnia – nic nowego
  await tick(store, async (t) => notes.push(t), new Date(2026, 11, 11, 15, 0));
  assert.equal(notes.length, 1);
  const r = await handle('wyślij przypomnienia', store, at9, { useBrain: false });
  assert.match(r.reply, /Wysłane \(1\): sun@biuro\.pl/);
  assert.equal(sent.length, 1);
  assert.ok(MAIL.paymentsView(store.state, at9).find((x) => x.id === p.id).lastReminder);
  // w dniu terminu – nowe przypomnienie; zapłata kasuje niewysłane
  await tick(store, async (t) => notes.push(t), new Date(2026, 11, 14, 9, 1));
  assert.equal(MAIL.drafts(store.state).length, 1);
  assert.match(MAIL.drafts(store.state)[0].body, /dziś \(14\.12\.2026\)/);
  MAIL.markPaid(store, p.id, NOW);
  assert.equal(MAIL.drafts(store.state).length, 0);
  // automat: po terminie idzie samo
  MAIL.saveMailSettings(store, { autoReminders: true });
  MAIL.addPayment(store, { client: 'Spóźnialski', email: 'late@x.pl', amount: 500, due: '2026-11-20' }, NOW);
  const auto = [];
  await tick(store, async (t) => auto.push(t), new Date(2026, 11, 15, 9, 0));
  assert.match(auto.join('\n'), /poszły same[\s\S]*late@x\.pl/);
  assert.match(sent.at(-1).subject, /Zaległa płatność/);
  MAIL._setFetch((...a) => fetch(...a));
});

test('crm_import z załącznika w rozmowie', async () => {
  const store = await fresh();
  const f = await Files.saveFile(store, { name: 'ovb-kopia.json', mime: 'application/json', data: Buffer.from(JSON.stringify(OVB)).toString('base64') }, NOW);
  const out = await runTool('crm_import', { file_id: f.id, name: 'OVB CRM' }, store, NOW);
  assert.match(out, /2 firm\/kontaktów, 1 telefonów/);
  assert.match(await runTool('crm_search', { query: 'kraków', filter: 'z_telefonem' }, store, NOW), /Kowal-Bud/);
});
