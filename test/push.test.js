import test from 'node:test';
import assert from 'node:assert/strict';
import * as Push from '../server/push.js';

const sub = (n) => ({ endpoint: `https://web.push.apple.com/abc${n}`, keys: { p256dh: 'p', auth: 'a' } });
const mkStore = () => { const s = { state: {}, saved: 0 }; s.save = () => { s.saved++; }; return s; };

test('subskrypcje: zapis, nazwa urządzenia, bez duplikatów, walidacja', () => {
  const st = {};
  Push.addSubscription(st, sub(1), { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
  Push.addSubscription(st, sub(1), { ua: 'iPhone' });
  assert.equal(Push.subscriptionCount(st), 1);
  assert.equal(Push.devices(st)[0].device, 'iPhone');
  assert.throws(() => Push.addSubscription(st, { endpoint: 'http://x' }));
  assert.ok(Push.removeSubscription(st, sub(1).endpoint));
  assert.equal(Push.subscriptionCount(st), 0);
});

test('payload: pierwsza linia jako tytuł', () => {
  assert.deepEqual(Push.toPayload('⏰ Przypomnienie: kawa'), { title: '⏰ Przypomnienie: kawa', body: '⏰ Przypomnienie: kawa', url: '/#/rozmowa' });
  const p = Push.toPayload('☀️ **Dzień dobry**\nMasz 3 zadania');
  assert.equal(p.title, '☀️ Dzień dobry');
  assert.equal(p.body, 'Masz 3 zadania');
});

test('wysyłka: usuwa wygasłe, rzuca gdy nic nie doszło', async () => {
  process.env.VAPID_PUBLIC_KEY = 'pub'; process.env.VAPID_PRIVATE_KEY = 'priv';
  const sent = [];
  Push._setLib({ setVapidDetails() {}, async sendNotification(s, payload) { if (s.endpoint.endsWith('2')) throw Object.assign(new Error('gone'), { statusCode: 410 }); sent.push(JSON.parse(payload)); } });
  const store = mkStore();
  Push.addSubscription(store.state, sub(1)); Push.addSubscription(store.state, sub(2));
  assert.equal(await Push.sendPush(store, 'Cześć'), 1);
  assert.equal(Push.subscriptionCount(store.state), 1);
  assert.equal(sent[0].title, 'Cześć');
  Push.removeSubscription(store.state, sub(1).endpoint);
  await assert.rejects(() => Push.sendPush(store, 'x'));
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
});
