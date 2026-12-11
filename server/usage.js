// Licznik kosztów Claude API.
// Anthropic nie podaje salda konta przez zwykły klucz API, więc Jarvis liczy sam:
// każda odpowiedź mózgu zwraca zużyte tokeny (usage) – mnożymy je przez cennik.
// Szef raz wpisuje saldo z konsoli („mam 10 $”), a Jarvis odejmuje od niego wydatki.

// $ za 1 mln tokenów. Zapis do cache = 1,25 × wejście.
const PRICES = {
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { in: 2, out: 10, cacheRead: 0.2 },
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-opus-5': { in: 5, out: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { in: 5, out: 25, cacheRead: 0.5 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01 },
};
const WEB_SEARCH_USD = 0.01; // 10 $ za 1000 wyszukiwań
export const USD_PLN = Number(process.env.USD_PLN) || 3.7;
const DAYS_KEPT = 120;

const priceFor = (model = '') => PRICES[model] || PRICES[Object.keys(PRICES).find((k) => model.startsWith(k))] || PRICES['claude-opus-5-5'];

/** Koszt jednej odpowiedzi API w dolarach. */
export function costOf(usage = {}, model) {
  const p = priceFor(model);
  const tokens = (usage.input_tokens || 0) * p.in
    + (usage.output_tokens || 0) * p.out
    + (usage.cache_creation_input_tokens || 0) * p.in * 1.25
    + (usage.cache_read_input_tokens || 0) * p.cacheRead;
  const searches = usage.server_tool_use?.web_search_requests || 0;
  return tokens / 1e6 + searches * WEB_SEARCH_USD;
}

const dayKey = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }); // RRRR-MM-DD

function bucket(state) {
  state.usage ||= { days: {}, totalUsd: 0, since: null };
  return state.usage;
}

/** Dopisuje koszt odpowiedzi do licznika (nie zapisuje – robi to wywołujący). */
export function recordUsage(state, usage, model, now = new Date()) {
  const u = bucket(state);
  const usd = costOf(usage, model);
  const key = dayKey(now);
  const d = (u.days[key] ||= { usd: 0, calls: 0, inTok: 0, outTok: 0, searches: 0 });
  d.usd += usd;
  d.calls += 1;
  d.inTok += (usage?.input_tokens || 0) + (usage?.cache_creation_input_tokens || 0) + (usage?.cache_read_input_tokens || 0);
  d.outTok += usage?.output_tokens || 0;
  d.searches += usage?.server_tool_use?.web_search_requests || 0;
  u.totalUsd += usd;
  u.since ||= now.toISOString();
  const keys = Object.keys(u.days).sort();
  while (keys.length > DAYS_KEPT) delete u.days[keys.shift()];
  return usd;
}

/** Szef podaje aktualne saldo z konsoli – od tej chwili liczymy w dół. */
export function setBalance(state, usd, now = new Date()) {
  const amount = usd === '' || usd == null ? NaN : Number(usd);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) throw new Error('Podaj saldo w dolarach, np. 10 albo 4.75.');
  state.credits = { balanceUsd: amount, setAt: now.toISOString(), totalAtSet: bucket(state).totalUsd, source: state.credits?.source };
  return state.credits;
}

/** Pełny obraz: saldo, wydatki dziś / w miesiącu, średnia dzienna i na ile starczy. */
export function creditsStatus(state, now = new Date()) {
  const u = bucket(state);
  const today = dayKey(now);
  const month = today.slice(0, 7);
  const days = Object.entries(u.days).sort(([a], [b]) => a.localeCompare(b));
  const sum = (list) => list.reduce((s, [, d]) => s + d.usd, 0);
  const todayUsd = u.days[today]?.usd || 0;
  const monthUsd = sum(days.filter(([k]) => k.startsWith(month)));
  const last7 = days.filter(([k]) => (now - new Date(`${k}T12:00:00`)) / 864e5 < 7.5);
  const avgDaily = last7.length ? sum(last7) / 7 : 0;
  let balance = null;
  if (state.credits) {
    const spent = u.totalUsd - state.credits.totalAtSet;
    const remainingUsd = Math.max(0, state.credits.balanceUsd - spent);
    balance = {
      setUsd: state.credits.balanceUsd,
      setAt: state.credits.setAt,
      spentSinceUsd: spent,
      remainingUsd,
      daysLeft: avgDaily > 0 ? Math.floor(remainingUsd / avgDaily) : null,
    };
  }
  return {
    usdPln: USD_PLN,
    todayUsd,
    monthUsd,
    totalUsd: u.totalUsd,
    since: u.since,
    avgDailyUsd: avgDaily,
    balance,
    history: days.slice(-30).map(([date, d]) => ({ date, ...d })),
    billingUrl: 'https://platform.claude.com/settings/billing',
  };
}

const money = (usd) => `${usd.toFixed(2)} $ (≈ ${(usd * USD_PLN).toFixed(2)} zł)`;

/** Krótki opis dla czatu / Telegrama. */
export function creditsText(state, now = new Date()) {
  const c = creditsStatus(state, now);
  const lines = [];
  if (c.balance) {
    lines.push(`💳 Zostało ok. ${money(c.balance.remainingUsd)} z ${c.balance.setUsd.toFixed(2)} $ wpisanych ${new Date(c.balance.setAt).toLocaleDateString('pl-PL')}.`);
    if (c.balance.daysLeft != null) lines.push(`Przy obecnym tempie starczy na ok. ${c.balance.daysLeft} dni.`);
  } else {
    lines.push('💳 Nie znam jeszcze salda – powiedz np. „mam 10 $ kredytów”, a będę odliczał.');
  }
  lines.push(`Dziś: ${money(c.todayUsd)} · ten miesiąc: ${money(c.monthUsd)} · średnio dziennie: ${money(c.avgDailyUsd)}.`);
  lines.push(`Dokładne saldo: ${c.billingUrl}`);
  return lines.join('\n');
}
