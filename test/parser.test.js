import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, parseWhen, categorize } from '../shared/parser.js';

// Sobota, 5 grudnia 2026, 10:00 (czas lokalny – testy uruchamiane z TZ=Europe/Warsaw)
const NOW = new Date(2026, 11, 5, 10, 0);
const at = (d, h, m = 0, mo = 11) => new Date(2026, mo, d, h, m).getTime();

test('zadanie', () => {
  assert.deepEqual(parse('zadanie: kupić domenę', NOW), { type: 'task', text: 'kupić domenę' });
  assert.deepEqual(parse('Zadanie kupić mleko', NOW), { type: 'task', text: 'kupić mleko' });
});

test('notatka', () => {
  assert.deepEqual(parse('notatka: pomysł na nazwę', NOW), { type: 'note', text: 'pomysł na nazwę' });
});

test('wydatek z kategorią', () => {
  const r = parse('wydatek 45 zł obiad', NOW);
  assert.equal(r.type, 'expense');
  assert.equal(r.amount, 45);
  assert.equal(r.desc, 'obiad');
  assert.equal(r.category, 'jedzenie');
  assert.equal(r.business, false);
});

test('wydatek z przecinkiem, „na” i biznesem', () => {
  const r = parse('wydałem 120,50 zł na paliwo biznes', NOW);
  assert.equal(r.amount, 120.5);
  assert.equal(r.desc, 'paliwo');
  assert.equal(r.category, 'transport');
  assert.equal(r.business, true);
});

test('wydatek bez kwoty → błąd', () => {
  assert.ok(parse('wydatek obiad', NOW).error);
});

test('przypomnij za 20 min', () => {
  const r = parse('przypomnij za 20 min zadzwoń do mamy', NOW);
  assert.equal(r.type, 'reminder');
  assert.equal(r.at.getTime(), at(5, 10, 20));
  assert.equal(r.text, 'zadzwoń do mamy');
});

test('przypomnij mi jutro o 9 o fakturze', () => {
  const r = parse('przypomnij mi jutro o 9 o fakturze', NOW);
  assert.equal(r.at.getTime(), at(6, 9));
  assert.equal(r.text, 'fakturze');
});

test('przypomnij w piątek', () => {
  const r = parse('przypomnij w piątek o 8:15 wysłać raport', NOW);
  assert.equal(r.at.getTime(), at(11, 8, 15));
  assert.equal(r.text, 'wysłać raport');
});

test('przypomnij bez czasu → błąd', () => {
  assert.ok(parse('przypomnij zadzwonić', NOW).error);
});

test('spotkanie jutro 14:30', () => {
  const r = parse('spotkanie jutro 14:30 call z dostawcą', NOW);
  assert.equal(r.type, 'meeting');
  assert.equal(r.at.getTime(), at(6, 14, 30));
  assert.equal(r.text, 'call z dostawcą');
});

test('spotkanie z datą 12.12', () => {
  const r = parse('spotkanie 12.12 o 18 kolacja firmowa', NOW);
  assert.equal(r.at.getTime(), at(12, 18));
  assert.equal(r.text, 'kolacja firmowa');
});

test('sama godzina, która minęła → jutro', () => {
  const { at: d } = parseWhen('o 8:00 coś', NOW);
  assert.equal(d.getTime(), at(6, 8));
});

test('za 2 h i za pół godziny', () => {
  assert.equal(parseWhen('za 2 h', NOW).at.getTime(), at(5, 12));
  assert.equal(parseWhen('za pół godziny', NOW).at.getTime(), at(5, 10, 30));
});

test('komendy', () => {
  assert.deepEqual(parse('/zrobione 2', NOW), { type: 'command', name: 'zrobione', args: ['2'] });
  assert.deepEqual(parse('/dziś', NOW), { type: 'command', name: 'dzis', args: [] });
  assert.equal(parse('/start@jarvis_bot', NOW).name, 'start');
});

test('nieznane', () => {
  assert.equal(parse('jak się masz?', NOW).type, 'unknown');
});

test('kategorie', () => {
  assert.equal(categorize('Biedronka zakupy'), 'jedzenie');
  assert.equal(categorize('apteka'), 'zdrowie');
  assert.equal(categorize('coś dziwnego'), 'inne');
});
