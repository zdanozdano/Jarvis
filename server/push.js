// Powiadomienia push na telefon (Web Push) – zamiast Telegrama.
// iPhone: działa tylko z ikonki Jarvisa dodanej do ekranu początkowego (iOS 16.4+).
// Klucze VAPID: VAPID_PUBLIC_KEY i VAPID_PRIVATE_KEY w Renderze (prywatny = sekret).

import webpush from 'web-push';

let lib = webpush;
export function _setLib(l) { lib = l; }

const PUB = () => process.env.VAPID_PUBLIC_KEY || '';
const PRIV = () => process.env.VAPID_PRIVATE_KEY || '';
const SUBJECT = () => process.env.VAPID_SUBJECT || process.env.RENDER_EXTERNAL_URL || 'https://jarvis-6goh.onrender.com';

export const pushEnabled = () => Boolean(PUB() && PRIV());
export const publicKey = () => PUB();

let configured = false;
function configure() {
  if (configured || !pushEnabled()) return;
  lib.setVapidDetails(SUBJECT(), PUB(), PRIV());
  configured = true;
}

const subs = (state) => ((state.push ||= { subs: [] }).subs);

/** Zapisuje subskrypcję urządzenia (jedna na endpoint). */
export function addSubscription(state, sub, { ua = '', now = new Date() } = {}) {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) {
    throw new Error('Niepoprawna subskrypcja powiadomień.');
  }
  const list = subs(state);
  const i = list.findIndex((s) => s.endpoint === sub.endpoint);
  const rec = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, device: deviceName(ua), at: now.toISOString() };
  if (i >= 0) list[i] = rec; else list.push(rec);
  while (list.length > 10) list.shift();
  return rec;
}

export function removeSubscription(state, endpoint) {
  const list = subs(state);
  const before = list.length;
  state.push.subs = list.filter((s) => s.endpoint !== endpoint);
  return before !== state.push.subs.length;
}

export const subscriptionCount = (state) => subs(state).length;
export const devices = (state) => subs(state).map((s) => ({ device: s.device, at: s.at }));

function deviceName(ua) {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Urządzenie';
}

/** Tytuł = pierwsza linia (bez emoji na początku), treść = reszta. */
export function toPayload(text, url = '/#/rozmowa') {
  const clean = String(text).replace(/\*\*?|__|`/g, '').trim();
  const [first, ...rest] = clean.split('\n');
  const title = first.length <= 60 ? first : 'Jarvis';
  const body = (first.length <= 60 ? rest.join('\n') : clean).trim() || first;
  return { title, body: body.slice(0, 900), url };
}

/**
 * Wysyła tekst na wszystkie zapisane urządzenia.
 * Rzuca błąd, gdy nie dotarło nigdzie (harmonogram spróbuje ponownie).
 * Zwraca liczbę urządzeń, do których dotarło; usuwa wygasłe subskrypcje.
 */
export async function sendPush(store, text, { url } = {}) {
  if (!pushEnabled()) throw new Error('Powiadomienia wyłączone (brak kluczy VAPID).');
  configure();
  const list = subs(store.state).slice();
  if (!list.length) throw new Error('Żadne urządzenie nie włączyło powiadomień.');
  const payload = JSON.stringify(toPayload(text, url));
  let ok = 0;
  let removed = false;
  for (const s of list) {
    try {
      await lib.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 6 * 3600, urgency: 'high' });
      ok++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        removeSubscription(store.state, s.endpoint);
        removed = true;
      } else {
        console.error('[push]', e?.statusCode ?? '', e?.body || e?.message);
      }
    }
  }
  if (removed) store.save();
  if (!ok) throw new Error('Powiadomienie nie dotarło do żadnego urządzenia.');
  return ok;
}
