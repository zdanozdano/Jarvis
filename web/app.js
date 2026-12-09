// Panel Jarvisa – logika.
const $ = (id) => document.getElementById(id);
let pw = localStorage.getItem('jarvis_pw') || '';
let state = null;

const DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const CAT_COLORS = {
  jedzenie: 'oklch(62% 0.23 27)', transport: 'oklch(84% 0.13 172)', rachunki: 'oklch(78% 0.15 70)',
  rozrywka: 'oklch(68% 0.17 330)', zdrowie: 'oklch(75% 0.13 140)', dom: 'oklch(72% 0.12 230)',
  ubrania: 'oklch(65% 0.16 300)', inne: 'oklch(60% 0.02 25)',
};
const EXAMPLES = [
  'wydatek 32 zł kawa i ciastko',
  'spotkanie jutro 14:30 call z dostawcą',
  'przypomnij za 20 min zadzwoń do mamy',
  'zadanie: kupić domenę',
  'notatka: pomysł na prezent',
  '/briefing',
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = (d) => d.toDateString();
const zl = (n) => n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

async function api(path, body, method) {
  const res = await fetch(path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: 'Bearer ' + encodeURIComponent(pw), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

/* ---------- Nagłówek ---------- */
function greetingFor(h) {
  if (h < 5) return 'Nie śpisz jeszcze,';
  if (h < 12) return 'Dzień dobry,';
  if (h < 18) return 'Witaj,';
  return 'Dobry wieczór,';
}

function renderHeader() {
  const now = new Date();
  $('today').textContent = `${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  const name = state?.owner?.name?.trim();
  $('greeting').innerHTML = `${greetingFor(now.getHours())}<br><em>${esc(name || 'szefie')}.</em>`;
}

function renderClock() {
  const d = new Date();
  $('clock').innerHTML = `${hhmm(d)}<span class="sec">:${pad(d.getSeconds())}</span>`;
}

function renderSummary() {
  const now = new Date();
  const todayItems = state.upcoming.filter((i) => dayKey(new Date(i.at)) === dayKey(now) && new Date(i.at) >= now);
  const next = state.upcoming.find((i) => new Date(i.at) >= now);
  const tasks = state.tasks.length;
  const parts = [];
  if (todayItems.length) parts.push(`Do końca dnia: <b>${todayItems.length} ${plural(todayItems.length, 'pozycja', 'pozycje', 'pozycji')}</b> w kalendarzu`);
  else parts.push('Kalendarz na dziś jest czysty');
  parts.push(tasks ? `<b>${tasks} ${plural(tasks, 'otwarte zadanie', 'otwarte zadania', 'otwartych zadań')}</b>` : 'zero zaległych zadań');
  let text = parts.join(' i ') + '.';
  if (next) {
    const at = new Date(next.at);
    const when = dayKey(at) === dayKey(now) ? `o ${hhmm(at)}` : `${DAYS[at.getDay()]} o ${hhmm(at)}`;
    text += ` Najbliżej: <b>${esc(next.text)}</b>, ${when}.`;
  }
  if (state.doneToday) text += ` Dziś odhaczone: ${state.doneToday}.`;
  $('summary').innerHTML = text;
}

/* ---------- Oś czasu ---------- */
function renderTimeline() {
  const now = new Date();
  const el = $('timeline');
  if (!state.upcoming.length) {
    el.innerHTML = `<li class="empty">Nic w planach na najbliższy tydzień. Spróbuj: <code data-try="spotkanie jutro 14:30 call z dostawcą">spotkanie jutro 14:30 call z dostawcą</code></li>`;
    return;
  }
  const nextIdx = state.upcoming.findIndex((i) => new Date(i.at) >= now);
  let lastDay = '';
  const html = [];
  state.upcoming.forEach((item, idx) => {
    const at = new Date(item.at);
    const k = dayKey(at);
    if (k !== lastDay) {
      lastDay = k;
      const diff = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
      const label = diff === 0 ? 'dziś' : diff === 1 ? 'jutro' : `${DAYS[at.getDay()]}, ${at.getDate()} ${MONTHS[at.getMonth()]}`;
      html.push(`<li class="timeline__day">${label}</li>`);
    }
    const cls = ['timeline__item', `timeline__item--${item.kind}`];
    if (idx === nextIdx) cls.push('timeline__item--next');
    if (at < now) cls.push('timeline__item--past');
    html.push(`<li class="${cls.join(' ')}">
      <span class="timeline__time">${hhmm(at)}</span>
      <span class="timeline__mark" aria-hidden="true"></span>
      <span class="timeline__text">${esc(item.text)}<span class="timeline__kind">${item.kind === 'reminder' ? 'przypomnienie' : ''}</span></span>
    </li>`);
  });
  el.innerHTML = html.join('');
}

/* ---------- Zadania ---------- */
const CHECK = '<svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function renderTasks() {
  const el = $('tasks');
  $('tasksMeta').textContent = state.tasks.length ? `${state.tasks.length} ${plural(state.tasks.length, 'otwarte', 'otwarte', 'otwartych')}` : '';
  if (!state.tasks.length) {
    el.innerHTML = `<li class="empty">Czysto. Dodaj coś: <code data-try="zadanie: ">zadanie: …</code></li>`;
    return;
  }
  el.innerHTML = state.tasks.map((t, i) => `
    <li class="task" data-n="${i + 1}">
      <button class="task__check" aria-label="Oznacz jako zrobione: ${esc(t.text)}" style="color:#fff">${CHECK}</button>
      <span class="task__text">${esc(t.text)}</span>
      <span class="task__num">${i + 1}</span>
    </li>`).join('');
}

/* ---------- Pieniądze ---------- */
function renderMoney() {
  const m = state.money;
  const [whole, frac] = zl(m.month).split(',');
  $('moneyTotal').innerHTML = `${whole}<small>,${frac} zł</small>`;
  $('moneyWeek').textContent = `W tym tygodniu ${zl(m.week)} zł`;
  const total = m.byCategory.reduce((s, c) => s + c.amount, 0);
  const bar = $('moneyBar');
  if (!total) {
    bar.innerHTML = '';
    $('moneyLegend').innerHTML = `<li class="empty">Zapisz pierwszy wydatek: <code data-try="wydatek 45 zł obiad">wydatek 45 zł obiad</code></li>`;
    return;
  }
  bar.setAttribute('aria-label', m.byCategory.map((c) => `${c.category} ${zl(c.amount)} zł`).join(', '));
  bar.innerHTML = m.byCategory.map((c, i) =>
    `<span style="flex:${c.amount};background:${CAT_COLORS[c.category] || CAT_COLORS.inne};animation-delay:${i * 80}ms"></span>`).join('');
  $('moneyLegend').innerHTML = m.byCategory.map((c) =>
    `<li><i style="background:${CAT_COLORS[c.category] || CAT_COLORS.inne}"></i>${esc(c.category)}<b>${zl(c.amount)}</b></li>`).join('');
}

/* ---------- Notatki ---------- */
function renderNotes() {
  const el = $('notes');
  if (!state.notes.length) {
    el.innerHTML = `<li class="empty">Myśli, które warto zapamiętać: <code data-try="notatka: ">notatka: …</code></li>`;
    return;
  }
  el.innerHTML = state.notes.slice(0, 6).map((n) => {
    const d = new Date(n.at);
    return `<li class="note"><time datetime="${n.at}">${d.getDate()} ${MONTHS[d.getMonth()]}, ${hhmm(d)}</time>${esc(n.text)}</li>`;
  }).join('');
}

function renderStatus() {
  const push = (state.pushDevices || []).length > 0;
  const ok = Boolean(state.owner) || push;
  $('status').classList.toggle('status--warn', !ok);
  const brain = state.brain ? `mózg AI ✓${state.memoryCount ? ` · pamięta ${state.memoryCount} ${plural(state.memoryCount, 'fakt', 'fakty', 'faktów')}` : ''}` : 'bez mózgu AI';
  $('statusText').textContent = ok ? `online · ${push ? 'powiadomienia ✓' : 'Telegram ✓'} · ${brain}` : 'online · włącz powiadomienia';
}

function renderStats() {
  const now = new Date();
  const today = state.upcoming.filter((i) => dayKey(new Date(i.at)) === dayKey(now) && new Date(i.at) >= now).length;
  const row = (k, v, cls = '') => `<div class="stat ${cls}"><dt>${k}</dt><dd>${v}</dd></div>`;
  $('stats').innerHTML = [
    row('Zadania', pad(state.tasks.length)),
    row('Dziś w kalendarzu', pad(today)),
    row('Zrobione dziś', pad(state.doneToday || 0)),
    row('Wydatki / mies.', `${zl(state.money.month)} zł`),
    row('Pamięć', `${state.memoryCount || 0} ${plural(state.memoryCount || 0, 'fakt', 'fakty', 'faktów')}`),
    row('Baza wiedzy', `${state.kbCount || 0} dok.`),
    row('Mózg AI', state.brain ? 'online' : 'offline', state.brain ? 'stat--ok' : 'stat--off'),
    (state.pushDevices || []).length
      ? row('Powiadomienia', [...new Set(state.pushDevices)].join(', '), 'stat--ok')
      : row('Powiadomienia', '<a href="#/powiadomienia">włącz →</a>', 'stat--off'),
  ].join('');
}

function renderAll() {
  renderHeader();
  renderStats();
  renderSummary();
  renderTimeline();
  renderTasks();
  renderMoney();
  renderNotes();
  renderStatus();
}

async function refresh() {
  state = await api('/api/state');
  renderAll();
}

/* ---------- Rozmowa ---------- */
let typing = null;
function typeOut(text) {
  const el = $('replyText');
  clearInterval(typing);
  $('reply').hidden = false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = text; return; }
  let i = 0;
  el.textContent = '';
  const step = Math.max(1, Math.round(text.length / 90));
  typing = setInterval(() => {
    i += step;
    el.textContent = text.slice(0, i);
    if (i >= text.length) clearInterval(typing);
  }, 16);
}

function setThinking(on) {
  $('dock').classList.toggle('dock--busy', on);
  $('orbState').textContent = on ? 'Myślę' : 'Słucham';
  JarvisOrb.setState(on ? 'think' : 'idle');
}

async function send(text, via = 'web') {
  setThinking(true);
  const inChat = route.page === 'rozmowa';
  if (inChat) window.JarvisPages.rozmowaPending?.(text);
  const started = performance.now();
  try {
    const r = await api('/api/command', { text, via });
    // krótka pauza, żeby „myślenie” było widać
    await new Promise((res) => setTimeout(res, Math.max(0, 450 - (performance.now() - started))));
    if (!inChat) typeOut(r.reply);
    JarvisOrb.setState('pulse');
    await refresh();
    if (route.page !== 'centrum') showRoute();
    return r.reply;
  } finally {
    setThinking(false);
  }
}

/* ---------- Podstrony (#/wydatki, #/wiedza/12 …) ---------- */
const route = { page: 'centrum', arg: null };
function showRoute() {
  const [page = '', arg = null] = location.hash.replace(/^#\/?/, '').split('/');
  route.page = window.JarvisPages?.[page] ? page : 'centrum';
  route.arg = arg;
  if (route.page === 'rozmowa' && !$('reply').hidden) hideReply();
  document.querySelectorAll('[data-page]').forEach((el) => (el.hidden = el.dataset.page !== route.page));
  document.querySelectorAll('[data-nav]').forEach((a) => a.dataset.nav === route.page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const nav = document.querySelector(`[data-nav="${route.page}"]`);
  nav?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (route.page === 'centrum') return;
  const el = document.querySelector(`[data-page="${route.page}"]`);
  el.classList.remove('sub--in');
  JarvisPages[route.page](el, arg)
    .then(() => requestAnimationFrame(() => el.classList.add('sub--in')))
    .catch(handleErr);
}
window.addEventListener('hashchange', () => { showRoute(); window.scrollTo({ top: 0 }); });

/* ---------- Start ---------- */
function rotatePlaceholder() {
  let i = 0;
  const input = $('text');
  const set = () => (input.placeholder = `Napisz do Jarvisa… np. „${EXAMPLES[i++ % EXAMPLES.length]}”`);
  set();
  setInterval(() => { if (document.activeElement !== input && !input.value) set(); }, 4500);
}

function reveal(root) {
  root.querySelectorAll('.reveal').forEach((el, i) => el.style.setProperty('--i', i));
  requestAnimationFrame(() => root.classList.add('is-in'));
}

let started = false;
function showApp() {
  $('login').hidden = true;
  $('app').hidden = false;
  $('dock').hidden = false;
  if (started) return;
  started = true;
  JarvisOrb.mount(document.querySelector('.orb--hero'));
  reveal($('app'));
  renderClock();
  setInterval(renderClock, 1000);
  setInterval(() => refresh().catch(() => {}), 30000);
  rotatePlaceholder();
  showRoute();
}

function showLogin(msg = '') {
  $('app').hidden = true;
  $('dock').hidden = true;
  $('login').hidden = false;
  $('loginErr').textContent = msg;
  if (!showLogin.orb) showLogin.orb = JarvisOrb.mount(document.querySelector('.orb--login'));
  setTimeout(() => $('pw').focus(), 300);
}

function handleErr(e) {
  if (e.status === 401 || e.status === 503) {
    localStorage.removeItem('jarvis_pw');
    showLogin(e.message);
  } else {
    typeOut(`Coś poszło nie tak: ${e.message}`);
  }
}

$('loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  pw = $('pw').value.trim();
  JarvisOrb.setState('think');
  try {
    await refresh();
    localStorage.setItem('jarvis_pw', pw);
    JarvisOrb.setState('pulse');
    showApp();
  } catch (e) {
    JarvisOrb.setState('idle');
    $('loginErr').textContent = e.message;
  }
});

$('cmd').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const t = $('text').value.trim();
  if (!t) return;
  $('text').value = '';
  send(t).catch(handleErr);
});

// Odhaczanie zadań – od razu w interfejsie, potem na serwerze
$('tasks').addEventListener('click', (ev) => {
  const btn = ev.target.closest('.task__check');
  if (!btn) return;
  const li = btn.closest('.task');
  li.classList.add('task--done');
  setTimeout(() => li.classList.add('task--leaving'), 450);
  setTimeout(() => send('/zrobione ' + li.dataset.n).catch(handleErr), 750);
});

// Przykłady w pustych stanach wpisują się do paska
document.addEventListener('click', (ev) => {
  const ex = ev.target.closest('[data-try]');
  if (!ex) return;
  const input = $('text');
  input.value = ex.dataset.try;
  input.focus();
});

// Zamykanie odpowiedzi: przycisk albo Escape (odpowiedź sama nie znika; cała historia jest w zakładce Rozmowa)
const hideReply = () => { clearInterval(typing); $('reply').hidden = true; };
$('replyClose').addEventListener('click', hideReply);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') hideReply(); });

// „/” skupia pasek rozmowy
document.addEventListener('keydown', (ev) => {
  if (ev.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !$('dock').hidden) {
    ev.preventDefault();
    $('text').focus();
  }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

if (pw) refresh().then(showApp, (e) => showLogin(e.status === 401 ? '' : e.message));
else showLogin();

/* ---------- Mikrofon: mówisz, tekst wpisuje się do paska ---------- */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('mic');
  if (!SR || !btn) return;
  btn.hidden = false;
  let rec = null;
  const stop = () => { rec?.stop(); };
  btn.addEventListener('click', () => {
    if (rec) return stop();
    const input = $('text');
    const before = input.value ? input.value.trimEnd() + ' ' : '';
    rec = new SR();
    rec.lang = 'pl-PL';
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (ev) => {
      let said = '';
      for (const r of ev.results) said += r[0].transcript;
      input.value = before + said.trim();
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') typeOut('🎤 Zezwól przeglądarce na mikrofon (ikonka kłódki przy adresie strony) i spróbuj jeszcze raz.');
      else if (ev.error === 'network') typeOut('🎤 Ta przeglądarka nie obsługuje rozpoznawania mowy (np. Brave). Otwórz Jarvisa w Chrome albo Edge.');
    };
    rec.onend = () => { rec = null; btn.classList.remove('dock__mic--on'); btn.setAttribute('aria-label', 'Mów do Jarvisa'); input.focus(); };
    rec.start();
    btn.classList.add('dock__mic--on');
    btn.setAttribute('aria-label', 'Zatrzymaj nagrywanie');
  });
  // Wysłanie wiadomości kończy dyktowanie
  $('cmd').addEventListener('submit', stop, true);
})();

/* ---------- „Cześć Jarvis”: nasłuch, rozmowa głosem i odpowiedź na głos ----------
   Działa w przeglądarce (Chrome/Edge na komputerze, Chrome na Androidzie), za darmo.
   Słowo-klucz „Jarvis” (cześć/hej Jarvis …) → polecenie → odpowiedź czytana na głos.
   Przez 10 s po odpowiedzi można mówić dalej bez „Jarvis”. */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('wake');
  if (!SR || !btn || !window.speechSynthesis) return;
  btn.hidden = false;

  const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  // „Jarvis” bywa rozpoznawany różnie – łapiemy najczęstsze warianty
  // np. Jarvis, Jarwis, Jaruś, Dżarwis, Czarwis, Jervis, Garvis, „jar vis”
  const WAKE = /\b(?:j|dz|dzj|cz|g|d)?[ae]r\s?(?:v|w|u|f)\w*/;
  const isWake = (w) => WAKE.test(w) && !/^(jarmark|darmo|czarn|garnek|jaruzel)/.test(w);
  const GREET = /^(czesc|hej|hejka|siema|elo|halo|dzien dobry|dobry wieczor|ok|okej|sluchaj|no)[\s,!.]*/;

  let on = false, rec = null, speaking = false, busy = false, followUntil = 0, awaitingCmd = false, netErrors = 0;
  const NO_SR = '🎤 Ta przeglądarka nie obsługuje rozpoznawania mowy (np. Brave ją blokuje). Otwórz Jarvisa w Google Chrome albo Microsoft Edge – tam „Cześć Jarvis” działa.';
  const isBrave = Boolean(navigator.brave);
  const ua = navigator.userAgent;
  const isSafari = /safari/i.test(ua) && !/chrome|crios|chromium|android|edg|fxios/i.test(ua);
  // iPhone/iPad: Safari pozwala słuchać tylko po dotknięciu → tryb „dotknij i mów” (bez słowa „Jarvis”)
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let tapListening = false;
  const setTapUi = (v) => {
    btn.classList.toggle('wake--on', v);
    label.textContent = v ? 'Słucham… mów' : 'Dotknij i mów do Jarvisa';
    status(v ? 'Słucham' : 'Gotowy');
  };
  const heard = $('wakeHeard');
  const label = $('wakeLabel');
  const status = (t) => { $('orbState').textContent = t; };

  // Głos: najlepszy dostępny polski (Edge ma naturalne głosy „Online (Natural)”)
  let voice = null;
  const pickVoice = () => {
    const pl = speechSynthesis.getVoices().filter((v) => /^pl/i.test(v.lang));
    voice = pl.find((v) => /natural|online/i.test(v.name) && /marek/i.test(v.name))
      || pl.find((v) => /natural|online/i.test(v.name))
      || pl.find((v) => /google/i.test(v.name)) || pl[0] || null;
  };
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;

  const clean = (t) => String(t)
    .split(/\n\s*\n\s*Szczegóły:/i)[0]
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/[*_#`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);

  function speak(text) {
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(clean(text) || 'Gotowe.');
      u.lang = 'pl-PL';
      if (voice) u.voice = voice;
      u.rate = 1.05;
      speaking = true;
      stopRec(); // nie słuchamy samych siebie
      status('Mówię');
      JarvisOrb.setState('pulse');
      const done = () => { speaking = false; status(on ? 'Nasłuch' : isIOS ? 'Gotowy' : 'Słucham'); JarvisOrb.setState('idle'); resolve(); if (on) startRec(); };
      u.onend = done;
      u.onerror = done;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    });
  }

  async function command(text) {
    busy = true;
    heard.textContent = `„${text}”`;
    try {
      const reply = await send(text, 'voice');
      await speak(reply);
      followUntil = Date.now() + 10000;
    } catch (e) {
      await speak('Coś poszło nie tak. ' + (e.message || ''));
    } finally {
      busy = false;
    }
  }

  function onFinal(raw) {
    const t = fold(raw).trim();
    if (!t || busy) return;
    const m = t.split(/\s+/).some(isWake);
    if (m) {
      // tekst po „Jarvis” = polecenie (oryginalna pisownia z polskimi znakami)
      const words = raw.trim().split(/\s+/);
      const idx = fold(raw).trim().split(/\s+/).findIndex(isWake);
      const after = words.slice(idx + 1).join(' ').replace(/^[\s,.!?]+/, '');
      if (after.length > 2) return command(after);
      awaitingCmd = true;
      followUntil = Date.now() + 10000;
      return speak(GREET.test(t) || t.length <= 12 ? 'Cześć szefie, słucham.' : 'Słucham, szefie.');
    }
    if (awaitingCmd || Date.now() < followUntil) {
      awaitingCmd = false;
      return command(raw.trim());
    }
  }

  function startRec() {
    if ((!on && !tapListening) || speaking || rec) return;
    const r0 = new SR();
    rec = r0;
    rec.lang = 'pl-PL';
    // Safari nie radzi sobie z ciągłym nasłuchem – słuchamy zdanie po zdaniu i wznawiamy
    rec.continuous = !isSafari;
    rec.interimResults = true;
    const handled = new Set();
    let silence = null;
    const finalize = (i, text) => {
      clearTimeout(silence);
      if (handled.has(i) || rec !== r0) return;
      handled.add(i);
      if (tapListening) { tapListening = false; stopRec(); setTapUi(false); return command(text.trim()); }
      onFinal(text);
    };
    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const text = r[0].transcript;
        if (r.isFinal) finalize(i, text);
        else {
          heard.textContent = `słyszę: „${text.trim()}…”`; // widać, że mikrofon działa
          // Safari często nie oznacza końca zdania – 1,3 s ciszy = koniec wypowiedzi
          clearTimeout(silence);
          silence = setTimeout(() => finalize(i, text), 1300);
        }
      }
    };
    rec.onerror = (ev) => {
      if (tapListening) { tapListening = false; setTapUi(false); }
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setOn(false);
        typeOut('🎤 Zezwól przeglądarce na mikrofon (kłódka przy adresie strony) i włącz nasłuch jeszcze raz.');
      } else if (ev.error === 'network') {
        // Brave i niektóre przeglądarki blokują rozpoznawanie mowy – nie zapętlaj się po cichu
        if (++netErrors >= 2) { setOn(false); typeOut(NO_SR); }
      } else if (ev.error === 'audio-capture') {
        setOn(false);
        typeOut('🎤 Nie widzę mikrofonu. Sprawdź, czy jest podłączony i wybrany w ustawieniach systemu.');
      }
    };
    rec.onstart = () => { netErrors = Math.min(netErrors, 1); };
    // Chrome sam kończy nasłuch po ciszy – wznawiamy, dopóki tryb jest włączony
    rec.onend = () => {
      if (rec === r0) rec = null;
      if (tapListening) { tapListening = false; setTapUi(false); }
      if (on && !speaking) setTimeout(startRec, 250);
    };
    try { rec.start(); } catch { rec = null; }
  }
  function stopRec() { const r = rec; rec = null; if (r) { r.onend = null; try { r.abort(); } catch { /* ok */ } } }

  function setOn(v) {
    on = v;
    btn.setAttribute('aria-pressed', String(v));
    btn.classList.toggle('wake--on', v);
    label.textContent = v ? 'Nasłuch włączony' : 'Włącz „Cześć Jarvis”';
    localStorage.setItem('jarvis_wake', v ? '1' : '');
    status(v ? 'Nasłuch' : 'Słucham');
    if (v) startRec();
    else { stopRec(); speechSynthesis.cancel(); heard.textContent = ''; }
  }

  if (isIOS) label.textContent = 'Dotknij i mów do Jarvisa';
  btn.addEventListener('click', () => {
    if (!on && isBrave) { typeOut(NO_SR); return; }
    if (isIOS) {
      // każde dotknięcie = jedno polecenie; odpowiedź czytana na głos
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance('')); // odblokowanie głosu w tym dotknięciu
      if (tapListening) { tapListening = false; stopRec(); setTapUi(false); return; }
      heard.textContent = '';
      tapListening = true;
      setTapUi(true);
      startRec();
      return;
    }
    if (!on) {
      netErrors = 0;
      // pierwsze kliknięcie „odblokowuje” głos w przeglądarce
      speechSynthesis.speak(new SpeechSynthesisUtterance(''));
      setOn(true);
      speak('Nasłuch włączony. Powiedz: cześć Jarvis.');
    } else setOn(false);
  });
  // Wznowienie po odświeżeniu strony (przeglądarka pamięta zgodę na mikrofon)
  if (localStorage.getItem('jarvis_wake') && !isIOS) setTimeout(() => setOn(true), 1200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on && !rec && !speaking) startRec(); });
})();
