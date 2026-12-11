import test from 'node:test';
import assert from 'node:assert/strict';
import { costOf, recordUsage, setBalance, creditsStatus, creditsText } from '../server/usage.js';

test('koszt odpowiedzi Sonnet 5.5 z cache i wyszukiwaniem', () => {
  const usd = costOf({ input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, server_tool_use: { web_search_requests: 2 } }, 'claude-sonnet-5-5');
  assert.equal(usd.toFixed(4), (2 + 1 + 0.1 + 0.02).toFixed(4));
});

test('saldo odlicza wydatki i liczy dni', () => {
  const s = {};
  const now = new Date('2026-12-09T12:00:00+01:00');
  recordUsage(s, { input_tokens: 500_000 }, 'claude-sonnet-5-5', new Date('2026-12-08T12:00:00+01:00')); // 1 $
  setBalance(s, '10', now);
  recordUsage(s, { output_tokens: 100_000 }, 'claude-sonnet-5-5', now); // 1 $
  const c = creditsStatus(s, now);
  assert.equal(c.balance.remainingUsd.toFixed(2), '9.00');
  assert.equal(c.todayUsd.toFixed(2), '1.00');
  assert.equal(c.monthUsd.toFixed(2), '2.00');
  assert.ok(c.balance.daysLeft > 0);
  assert.match(creditsText(s, now), /Zostało ok\. 9\.00 \$/);
});

test('złe saldo odrzucone', () => {
  assert.throws(() => setBalance({}, ''));
  assert.throws(() => setBalance({}, 'abc'));
});
