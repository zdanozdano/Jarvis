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

async function api(path, body, method, { timeout = 120000, retry = true } = {}) {
  const once = async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      return await fetch(path, {
        method: method || (body ? 'POST' : 'GET'),
        headers: { Authorization: 'Bearer ' + encodeURIComponent(pw), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
      });
    } finally { clearTimeout(t); }
  };
  let res;
  try { res = await once(); }
  catch (e) {
    // brak sieci / serwer się budzi – jedna ponowna próba po chwili
    if (!retry) throw Object.assign(new Error(e.name === 'AbortError' ? 'Jarvis nie odpowiedział na czas.' : 'Brak połączenia z Jarvisem.'), { network: true });
    await new Promise((r) => setTimeout(r, 2500));
    try { res = await once(); }
    catch (e2) {
      window.jarvisDiag?.('network', `${path} ${e2.name}: ${e2.message}`);
      throw Object.assign(new Error(e2.name === 'AbortError' ? 'Jarvis nie odpowiedział na czas – spróbuj jeszcze raz.' : 'Brak połączenia z Jarvisem – sprawdź internet i spróbuj jeszcze raz.'), { network: true });
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status >= 500) window.jarvisDiag?.('http', `${path} ${res.status} ${data.error || ''}`);
    throw Object.assign(new Error(data.error || res.statusText || `Błąd ${res.status}`), { status: res.status });
  }
  return data;
}

/* ---------- Diagnostyka: błędy z telefonu trafiają do logów serwera ---------- */
let diagSent = 0;
window.jarvisDiag = (kind, detail = '') => {
  if (!pw || diagSent++ > 25) return;
  fetch('/api/diag', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + encodeURIComponent(pw), 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, detail: String(detail).slice(0, 300), page: location.hash, standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches }),
    keepalive: true,
  }).catch(() => {});
};
window.addEventListener('error', (e) => jarvisDiag('js-error', `${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => jarvisDiag('promise', e.reason?.message || String(e.reason)));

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

async function send(text, via = 'web', files = []) {
  setThinking(true);
  const inChat = route.page === 'rozmowa';
  if (inChat) window.JarvisPages.rozmowaPending?.(text, files);
  const started = performance.now();
  try {
    const r = await api('/api/command', { text, via, files: files.map((f) => f.id) });
    // krótka pauza, żeby „myślenie” było widać
    await new Promise((res) => setTimeout(res, Math.max(0, 450 - (performance.now() - started))));
    if (!inChat) typeOut(r.reply);
    JarvisOrb.setState('pulse');
    // odświeżenie panelu nie może zepsuć odpowiedzi
    await refresh().catch((e) => window.jarvisDiag?.('refresh', e.message));
    if (route.page !== 'centrum') showRoute();
    return r.reply;
  } catch (e) {
    if (inChat) showRoute(); // usuwa „pisze…”
    throw e;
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

/* ---------- Załączniki: zdjęcia i pliki do rozmowy ---------- */
const attached = []; // { key, name, mime, preview, file?, status: 'up'|'ok'|'err', promise }
const fileToDataUrl = (blob) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
// Zdjęcia zmniejszamy (max 1600 px, JPEG) – szybciej się wysyłają i taniej je ogląda AI
async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(heic|heif)$/i.test(file.name)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5e6 && /jpeg|png|webp/.test(file.type)) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
function renderAtt() {
  const box = $('attList');
  box.hidden = !attached.length;
  box.innerHTML = attached.map((a) => `
    <span class="att${a.status === 'up' ? ' att--busy' : a.status === 'err' ? ' att--err' : ''}" title="${esc(a.error || a.name)}">
      ${a.preview ? `<img src="${a.preview}" alt="">` : '<span class="att__icon">📄</span>'}
      <span class="att__name">${a.status === 'up' ? 'wysyłam… ' : a.status === 'err' ? '⚠️ ' : ''}${esc(a.name)}</span>
      <button class="att__x" type="button" data-attdel="${a.key}" aria-label="Usuń załącznik">×</button>
    </span>`).join('');
}
async function addFiles(list) {
  for (const raw of list) {
    if (attached.length >= 10) { typeOut('Maksymalnie 10 załączników naraz.'); break; }
    const a = { key: Math.random().toString(36).slice(2), name: raw.name || 'plik', mime: raw.type, status: 'up' };
    if (/^image\//.test(raw.type)) a.preview = URL.createObjectURL(raw);
    attached.push(a);
    renderAtt();
    a.promise = (async () => {
      const file = await shrinkImage(raw);
      if (file.size > 10 * 1024 * 1024) throw new Error('Plik większy niż 10 MB.');
      const data = await fileToDataUrl(file);
      const r = await api('/api/files', { name: file.name || a.name, mime: file.type || 'application/octet-stream', data }, null, { timeout: 180000 });
      a.id = r.id; a.src = r.src; a.status = 'ok';
      return r;
    })().catch((e) => { a.status = 'err'; a.error = e.message; jarvisDiag('upload', `${a.name}: ${e.message}`); throw e; })
      .finally(renderAtt);
    a.promise.catch(() => {});
  }
}
$('attInput').addEventListener('change', (ev) => { addFiles([...ev.target.files]); ev.target.value = ''; });
$('attList').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-attdel]');
  if (!b) return;
  const i = attached.findIndex((a) => a.key === b.dataset.attdel);
  if (i >= 0) attached.splice(i, 1);
  renderAtt();
});
// Wklejanie zdjęć (np. zrzut ekranu) prosto do paska
$('text').addEventListener('paste', (ev) => {
  const files = [...(ev.clipboardData?.files || [])];
  if (files.length) { ev.preventDefault(); addFiles(files); }
});

$('cmd').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const t = $('text').value.trim();
  if (!t && !attached.length) return;
  let files = [];
  if (attached.length) {
    setThinking(true);
    await Promise.allSettled(attached.map((a) => a.promise));
    setThinking(false);
    const bad = attached.filter((a) => a.status !== 'ok');
    if (bad.length) { typeOut(`Nie udało się wysłać: ${bad.map((a) => `${a.name} (${a.error || 'błąd'})`).join(', ')}. Usuń go (×) albo dodaj jeszcze raz.`); return; }
    files = attached.map((a) => ({ id: a.id, name: a.name, mime: a.mime, src: a.src }));
  }
  $('text').value = '';
  attached.length = 0;
  renderAtt();
  send(t, 'web', files).catch(handleErr);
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

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});

/* ---------- Samoczynna aktualizacja ----------
   Po wdrożeniu nowej wersji telefon (także ikonka na ekranie głównym) przeładowuje się sam,
   gdy wracasz do Jarvisa – nie trzeba go zamykać. Nie przerywa pisania ani rozmowy głosowej. */
(() => {
  let mine = null;
  const busy = () => $('text')?.value.trim() || $('dock')?.classList.contains('dock--busy') || $('wake')?.classList.contains('wake--on') || $('attList') && !$('attList').hidden;
  const check = async () => {
    try {
      const r = await fetch('/api/version', { cache: 'no-store' });
      const { version } = await r.json();
      if (!mine) { mine = version; return; }
      if (version && version !== mine && !busy()) location.reload();
    } catch { /* brak sieci – sprawdzimy później */ }
  };
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(() => { if (!document.hidden) check(); }, 5 * 60 * 1000);
})();

if (pw) refresh().then(showApp, (e) => showLogin(e.status === 401 ? '' : e.message));
else showLogin();

/* ---------- Dyktowanie: mówisz, tekst wpisuje się do paska ----------
   Słucha do skutku (Safari kończy po każdym zdaniu – wznawiamy). Stop: dotknij ponownie
   albo wyślij wiadomość; samo kończy się po 20 s ciszy. */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('mic');
  if (!SR || !btn) return;
  btn.hidden = false;
  let active = false, rec = null, base = '', done = '', idle = null;
  const input = $('text');
  const finish = () => {
    active = false;
    clearTimeout(idle);
    const r = rec; rec = null;
    if (r) { r.onend = null; r.onresult = null; try { r.stop(); } catch { /* ok */ } }
    btn.classList.remove('dock__mic--on');
    btn.setAttribute('aria-label', 'Dyktuj');
  };
  const bumpIdle = () => { clearTimeout(idle); idle = setTimeout(finish, 20000); };
  const start = () => {
    if (!active || rec) return;
    const r = new SR();
    rec = r;
    r.lang = 'pl-PL';
    r.interimResults = true;
    r.continuous = true;
    let session = '';
    r.onresult = (ev) => {
      session = '';
      for (const x of ev.results) session += x[0].transcript;
      input.value = (base + ' ' + done + ' ' + session).replace(/\s+/g, ' ').trim();
      bumpIdle();
    };
    r.onerror = (ev) => {
      if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      jarvisDiag('dictation-error', ev.error);
      if (/not-allowed/.test(ev.error)) { finish(); typeOut('🎤 iPhone nie pozwolił na mikrofon. Ustawienia → Safari → Mikrofon → Pozwól, albo użyj mikrofonu na klawiaturze.'); }
      else if (ev.error === 'network' || ev.error === 'audio-capture') { finish(); typeOut('🎤 Rozpoznawanie mowy nie działa w tej przeglądarce. Użyj mikrofonu na klawiaturze telefonu.'); }
    };
    r.onend = () => {
      if (rec === r) rec = null;
      if (session) { done = (done + ' ' + session).trim(); session = ''; }
      if (active) setTimeout(start, 150);
    };
    try { r.start(); } catch (e) { rec = null; jarvisDiag('dictation-start', e.message); finish(); }
  };
  btn.addEventListener('click', () => {
    if (active) return finish();
    active = true;
    base = input.value.trim();
    done = '';
    btn.classList.add('dock__mic--on');
    btn.setAttribute('aria-label', 'Zatrzymaj dyktowanie');
    bumpIdle();
    start();
  });
  // Wysłanie wiadomości kończy dyktowanie
  $('cmd').addEventListener('submit', finish, true);
})();

/* ---------- Rozmowa głosowa ----------
   Komputer: włączasz nasłuch → „Cześć Jarvis …” → rozmowa.
   iPhone: stukasz przycisk → od razu rozmowa (Apple nie pozwala słuchać w tle).
   W rozmowie Jarvis słucha cały czas: odpowiada po 5 s ciszy albo od razu, gdy na końcu
   powiesz „działaj Jarvis” / „odpowiedz”. Po odpowiedzi słucha dalej. Koniec: „koniec” / „to wszystko”, stuknięcie albo 90 s ciszy. */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('wake');
  if (!btn) return;
  const label = $('wakeLabel');
  const heard = $('wakeHeard');
  const status = (t) => { $('orbState').textContent = t; };
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /safari/i.test(ua) && !/chrome|crios|chromium|android|edg|fxios/i.test(ua);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  // Koniec wypowiedzi = „działaj Jarvis” (Jarvis słucha do skutku, przerwy nie przeszkadzają)
  const W = '(?:j|dz|dzj|cz|g|d)?[ae]r\\s?(?:v|w|u|f)\\w*';
  // Szybkie wysłanie: „działaj Jarvis”, „odpowiedz (mi)”, „dawaj”, „wyślij”, „zrób to” (też źle rozpoznane „działa Jarvis”)
  const GO_WORD = '(?:dzi?alaj|odpowiedz(?:\\s+mi)?(?:\\s+na\\s+(?:to\\s+)?pytanie)?|dawaj|wyslij|zrob\\s+to|lec|jedziesz)';
  const GO = new RegExp(`(?:^|\\s)(?:${GO_WORD}(?:\\s*[,.!]?\\s*${W})?|dzi?ala\\s*[,.!]?\\s*${W})[\\s.,!?]*$`);
  const GO_ONLY = new RegExp(`^[\\s,.!?]*(?:${GO_WORD}(?:\\s*[,.!]?\\s*${W})?|dzi?ala\\s*[,.!]?\\s*${W})[\\s.,!?]*$`);
  const PAUSE_MS = 5000; // bez słowa „działaj” – odpowiedź po 5 s ciszy
  const GO_WAIT = 900; // chwila na dokończenie „…Jarvis”
  const IDLE_MS = 180000;
  const MAX_TALK_MS = 60000; // najdłuższa jedna wypowiedź – potem odpowiadam i tak
  btn.hidden = false;

  const NO_SR = isIOS
    ? '🎤 Na tym ekranie iPhone nie udostępnia rozpoznawania mowy. Stuknij w pole „Napisz do Jarvisa” i użyj mikrofonu na klawiaturze – zadziała tak samo. Albo otwórz Jarvisa w Safari.'
    : '🎤 Ta przeglądarka nie obsługuje rozpoznawania mowy (np. Brave). Otwórz Jarvisa w Chrome, Edge albo Safari.';
  if (!SR || !window.speechSynthesis || navigator.brave) {
    label.textContent = 'Rozmowa głosowa';
    btn.addEventListener('click', () => {
      jarvisDiag('voice-unsupported', `${SR ? 'sr' : 'no-sr'} ${standalone ? 'standalone' : 'browser'}`);
      typeOut(NO_SR);
      $('text').focus();
    });
    return;
  }

  const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  // porównywanie treści bez wielkości liter, znaków i interpunkcji
  const norm = (t) => fold(String(t)).replace(/[^a-z0-9]+/g, ' ').trim();
  // „Jarvis” bywa rozpoznawany różnie: Jarvis, Jarwis, Jaruś, Dżarwis, Czarwis, Jervis, „jar vis”
  const WAKE = /\b(?:j|dz|dzj|cz|g|d)?[ae]r\s?(?:v|w|u|f)\w*/;
  const isWake = (w) => WAKE.test(w) && !/^(jarmark|darmo|czarn|garnek|jaruzel)/.test(w);
  const END = /^(koniec|to wszystko|dziekuje to wszystko|dzieki to wszystko|stop|wylacz sie|do widzenia|na razie)[\s.!]*$/;

  let mode = 'off'; // off | wake (czeka na „Jarvis”) | talk (rozmowa)
  let rec = null, speaking = false, busy = false, needTap = false, fails = 0;
  let buffer = '', session = '', woke = false;
  let silenceT = null, idleT = null;
  const said = () => `${buffer} ${session}`.replace(/\s+/g, ' ').trim();

  // Głos: najlepszy dostępny polski
  let voice = null;
  const pickVoice = () => {
    const pl = speechSynthesis.getVoices().filter((v) => /^pl/i.test(v.lang));
    voice = pl.find((v) => /natural|online/i.test(v.name) && /marek/i.test(v.name))
      || pl.find((v) => /natural|online|premium|enhanced|zosia/i.test(v.name))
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

  function ui() {
    btn.classList.toggle('wake--on', mode !== 'off');
    btn.setAttribute('aria-pressed', String(mode !== 'off'));
    if (needTap) label.textContent = 'Stuknij, żeby mówić dalej';
    else if (mode === 'off') label.textContent = isIOS ? 'Stuknij i rozmawiaj z Jarvisem' : 'Włącz „Cześć Jarvis”';
    else if (mode === 'wake') label.textContent = 'Czekam na „Cześć Jarvis”';
    else label.textContent = 'Słucham – mów śmiało';
    if (!speaking && !busy) status(mode === 'talk' ? 'Słucham' : mode === 'wake' ? 'Nasłuch' : 'Gotowy');
  }

  // Tekst dzielimy na krótkie kawałki: Chrome ucina dłuższe wypowiedzi po ok. 15 s
  const chunks = (t) => {
    const out = [];
    for (const sentence of t.match(/[^.!?…]+[.!?…]*\s*/g) || [t]) {
      let rest = sentence.trim();
      while (rest.length > 180) {
        let cut = rest.lastIndexOf(', ', 180);
        if (cut < 60) cut = rest.lastIndexOf(' ', 180);
        if (cut < 60) cut = 180;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
      }
      if (rest) out.push(rest);
    }
    return out.length ? out : ['Gotowe.'];
  };
  const isChromeDesktop = /chrome|chromium|edg/i.test(ua) && !/android|mobile/i.test(ua);
  // ElevenLabs: większe kawałki (lepsza intonacja, mniej zapytań)
  const SEP = ' ';
  const groups = (parts) => {
    const out = []; // { text, start } – start = indeks pierwszego zdania
    parts.forEach((p, idx) => {
      const last = out.at(-1);
      if (last && (last.text + SEP + p).length <= 400) last.text += SEP + p;
      else out.push({ text: p, start: idx });
    });
    return out;
  };
  let elevenOff = false;
  document.addEventListener('jarvis:tts-on', () => { elevenOff = false; if (state) state.tts = true; });
  const player = new Audio();
  player.preload = 'auto';
  player.setAttribute('playsinline', '');
  async function ttsAudio(text) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + encodeURIComponent(pw), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: ctl.signal,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `TTS ${res.status}`);
      return URL.createObjectURL(await res.blob());
    } finally { clearTimeout(t); }
  }
  function playUrl(url, text) {
    return new Promise((ok) => {
      let over = false;
      const end = () => { if (over) return; over = true; clearTimeout(guard); player.onended = player.onerror = null; ok(); };
      const guard = setTimeout(end, 6000 + text.length * 120);
      player.onended = end;
      player.onerror = () => { jarvisDiag('audio-error', player.error?.code); end(); };
      player.src = url;
      player.play().catch((e) => { jarvisDiag('audio-play', e.message); end(); });
    });
  }
  // iPhone: dźwięk musi zostać „odblokowany” dotknięciem
  const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  const unlockAudio = () => { try { player.src = SILENT; player.play().catch(() => {}); } catch { /* ok */ } };
  let speakId = 0;
  let stopSpeaking = null;

  function speak(text) {
    // poprzednia wypowiedź (jeśli trwa) kończy się od razu
    if (stopSpeaking) { const prev = stopSpeaking; speakId++; prev(); }
    return new Promise((resolve) => {
      stopRec(); // nie słuchamy samych siebie
      clearTimeout(silenceT);
      speaking = true;
      status('Mówię');
      JarvisOrb.setState('pulse');
      const id = ++speakId;
      const parts = chunks(clean(text) || 'Gotowe.');
      let finished = false;
      let keep = null;
      const done = () => {
        if (finished) return;
        finished = true;
        stopSpeaking = null;
        clearInterval(keep);
        speaking = false;
        JarvisOrb.setState('idle');
        ui();
        resolve();
        resume();
      };
      // Chrome na komputerze potrafi „zawiesić” mowę – co 10 s delikatnie ją budzimy
      if (isChromeDesktop) keep = setInterval(() => { if (speechSynthesis.speaking && !speechSynthesis.paused) { speechSynthesis.pause(); speechSynthesis.resume(); } }, 10000);
      stopSpeaking = done;
      speechSynthesis.cancel();
      let i = 0;
      const next = () => {
        if (id !== speakId || finished) return;
        if (i >= parts.length) return done();
        const t = parts[i++];
        const u = new SpeechSynthesisUtterance(t);
        u.lang = 'pl-PL';
        if (voice) u.voice = voice;
        u.rate = 1.05;
        let ended = false;
        const end = () => { if (ended) return; ended = true; clearTimeout(guard); next(); };
        u.onend = end;
        u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') jarvisDiag('tts-error', e.error); end(); };
        // gdy przeglądarka nie zgłosi końca kawałka – idziemy dalej sami
        const guard = setTimeout(end, 3000 + t.length * 110);
        speechSynthesis.speak(u);
      };
      // Głos ElevenLabs (gdy podłączony); przy błędzie reszta idzie głosem przeglądarki
      if (state?.tts && !elevenOff) {
        const big = groups(parts);
        const fetchPart = (k) => {
          if (k >= big.length) return Promise.resolve(null);
          const pr = ttsAudio(big[k].text);
          pr.catch(() => {}); // błąd obsłużymy przy odtwarzaniu
          return pr;
        };
        (async () => {
          let pending = fetchPart(0);
          for (let k = 0; k < big.length; k++) {
            if (id !== speakId || finished) return;
            let url;
            try { url = await pending; }
            catch (e) {
              jarvisDiag('eleven', e.message);
              if (/kredyty|klucz/i.test(e.message)) elevenOff = true;
              // reszta wypowiedzi głosem przeglądarki
              i = big[k].start;
              return next();
            }
            pending = fetchPart(k + 1); // następny kawałek pobiera się, gdy ten gra
            if (id !== speakId || finished) return;
            await playUrl(url, big[k].text);
            URL.revokeObjectURL(url);
          }
          done();
        })();
        return;
      }
      next();
    });
  }

  // Przerwanie mówienia (np. stuknięcie przycisku) – od razu słucha dalej
  function shutUp() {
    speakId++;
    speechSynthesis.cancel();
    try { player.pause(); } catch { /* ok */ }
    stopSpeaking?.();
  }

  function resume() {
    if (mode === 'off' || speaking || busy) return;
    resetIdle();
    startRec();
  }

  function resetIdle() {
    clearTimeout(idleT);
    if (mode !== 'talk') return;
    idleT = setTimeout(() => {
      if (busy || speaking) return resetIdle();
      // długa cisza: koniec rozmowy (komputer wraca do czekania na „Jarvis”)
      buffer = ''; session = '';
      setMode(isIOS ? 'off' : 'wake');
    }, IDLE_MS);
  }

  function startRec() {
    if (mode === 'off' || speaking || busy || rec) return;
    const r = new SR();
    rec = r;
    r.lang = 'pl-PL';
    // Safari źle znosi tryb ciągły – słucha zdanie po zdaniu, a my wznawiamy
    r.continuous = !isSafari;
    r.interimResults = true;
    let gotResult = false;
    r.onresult = (ev) => {
      if (rec !== r) return;
      let t = '';
      for (const x of ev.results) t += x[0].transcript;
      gotResult = true;
      fails = 0;
      // Safari (i czasem Chrome) po wznowieniu nasłuchu „powtarza” ostatnie zdanie – to nie nowe słowa
      const k = norm(t);
      if (k && buffer && (' ' + norm(buffer)).endsWith(' ' + k)) { session = ''; return; }
      session = t;
      onSpeech();
    };
    r.onerror = (ev) => {
      if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      jarvisDiag('voice-error', `${ev.error} mode=${mode} ${standalone ? 'standalone' : 'browser'}`);
      if (/not-allowed/.test(ev.error)) {
        if (mode === 'talk' && !gotResult && fails === 0 && isIOS) { needTap = true; ui(); return; }
        setMode('off');
        typeOut(isIOS && standalone ? NO_SR : '🎤 Zezwól na mikrofon i rozpoznawanie mowy (iPhone: Ustawienia → Safari → Mikrofon; komputer: kłódka przy adresie strony) i spróbuj jeszcze raz.');
      } else if (ev.error === 'audio-capture') {
        setMode('off');
        typeOut('🎤 Nie widzę mikrofonu. Sprawdź, czy jest podłączony i wybrany w ustawieniach systemu.');
      } else if (ev.error === 'network' || ev.error === 'language-not-supported') {
        // Usługa rozpoznawania mowy (Google w Chrome) chwilowo nie odpowiada – ponawiamy z przerwą
        fails++;
        if (fails >= 6) {
          setMode('off');
          typeOut(navigator.brave ? NO_SR : '🎤 Rozpoznawanie mowy w tej przeglądarce przestało odpowiadać (to usługa Google w Chrome). Sprawdź internet i włącz rozmowę jeszcze raz – a w międzyczasie pisz w pasku.');
        } else {
          heard.textContent = `⚠️ rozpoznawanie mowy nie odpowiada – ponawiam (${fails}/5)…`;
        }
      }
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      if (session) { buffer = `${buffer} ${session}`.trim(); session = ''; }
      if (mode === 'off' || speaking || busy || needTap) return;
      // po błędach sieci czekamy coraz dłużej (0,3 s, 0,6 s, 1,2 s…), żeby nie zapchać usługi
      setTimeout(startRec, fails ? Math.min(5000, 300 * 2 ** (fails - 1)) : 200);
    };
    try { r.start(); }
    catch (e) {
      rec = null;
      jarvisDiag('voice-start', e.message);
      if (isIOS) { needTap = true; ui(); }
    }
  }

  function stopRec() {
    const r = rec;
    rec = null;
    if (r) {
      r.onend = null; r.onresult = null; r.onerror = null;
      try { r.abort(); } catch { /* ok */ }
      if (session) { buffer = `${buffer} ${session}`.trim(); session = ''; }
    }
  }

  let lastHeard = '';
  let firstWordAt = 0;
  let countT = null;
  // Odliczanie widoczne na ekranie: „odpowiem za 3 s”
  function countdown(ms) {
    clearInterval(countT);
    const until = Date.now() + ms;
    const show = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0 || busy || speaking || mode !== 'talk') return clearInterval(countT);
      const t = said();
      heard.textContent = `słyszę: „${t.length > 120 ? '…' + t.slice(-120) : t}” · odpowiem za ${left} s (stuknij, by od razu)`;
    };
    show();
    countT = setInterval(show, 500);
  }
  function onSpeech() {
    const t = said();
    if (!t || busy || speaking) return;
    // ta sama treść drugi raz (inna wielkość liter, kropka) nie przedłuża czekania
    const key = norm(t);
    if (key === lastHeard) return;
    lastHeard = key;
    heard.textContent = `słyszę: „${t.length > 140 ? '…' + t.slice(-140) : t}”`;
    if (mode === 'wake') {
      const words = t.split(/\s+/);
      const idx = words.findIndex((w) => isWake(fold(w)));
      if (idx < 0) {
        // bez „Jarvis” nic nie robimy; trzymamy tylko końcówkę
        if (buffer.length > 300) buffer = buffer.slice(-150);
        return;
      }
      woke = true;
      mode = 'talk';
      ui();
    }
    resetIdle();
    clearTimeout(silenceT);
    if (!firstWordAt) firstWordAt = Date.now();
    const f = fold(t);
    if (GO.test(f)) {
      clearInterval(countT);
      heard.textContent = `▶ „${t.length > 140 ? '…' + t.slice(-140) : t}”`;
      silenceT = setTimeout(() => submit('słowo'), GO_WAIT);
    } else if (END.test(f)) {
      silenceT = setTimeout(() => submit('koniec'), 1500);
    } else if (Date.now() - firstWordAt > MAX_TALK_MS) {
      // bezpiecznik: szum w tle nie może trzymać nasłuchu w nieskończoność
      silenceT = setTimeout(() => submit('limit'), 300);
    } else {
      silenceT = setTimeout(() => submit('cisza'), PAUSE_MS);
      countdown(PAUSE_MS);
    }
  }

  let submits = 0;
  async function submit(why = 'cisza') {
    clearInterval(countT);
    if (busy || speaking || mode !== 'talk') return;
    let t = said();
    const goEnd = GO.test(fold(t));
    if (submits++ < 3) jarvisDiag('voice-submit', `${why} ${Math.round((Date.now() - firstWordAt) / 1000)}s ${t.length} zn.`);
    buffer = ''; session = ''; lastHeard = ''; firstWordAt = 0;
    stopRec();
    if (goEnd) {
      // odcinamy końcowe „działaj (Jarvis)” – liczymy słowa w wersji bez polskich znaków
      // odcinamy końcową frazę („działaj Jarvis”, „odpowiedz mi” …) – najdłuższą pasującą, max 4 słowa
      const words = t.split(/\s+/);
      let start = words.length;
      for (let k = Math.max(0, words.length - 4); k < words.length; k++) {
        if (GO_ONLY.test(fold(words.slice(k).join(' ')))) { start = k; break; }
      }
      t = words.slice(0, Math.max(0, start)).join(' ').replace(/[\s,.!?]+$/, '');
    }
    if (woke) {
      // wszystko do „Jarvis” włącznie to powitanie, nie polecenie
      const words = t.split(/\s+/);
      const idx = words.findIndex((w) => isWake(fold(w)));
      if (idx >= 0) t = words.slice(idx + 1).join(' ').replace(/^[\s,.!?]+/, '');
      woke = false;
    }
    if (!t || t.length < 2) return speak('Słucham, szefie.');
    if (END.test(fold(t))) {
      await speak('Do usłyszenia, szefie.');
      return setMode(isIOS ? 'off' : 'wake');
    }
    busy = true;
    status('Myślę');
    heard.textContent = `„${t}”`;
    let reply;
    try {
      reply = await send(t, 'voice');
    } catch (e) {
      jarvisDiag('voice-send', e.message);
      reply = `Nie udało się połączyć z Jarvisem. ${e.message || ''}`;
    } finally {
      busy = false;
    }
    await speak(reply);
  }

  function setMode(m) {
    mode = m;
    needTap = false;
    clearTimeout(silenceT);
    clearInterval(countT);
    if (m === 'off') {
      clearTimeout(idleT);
      stopRec();
      buffer = ''; session = ''; woke = false; lastHeard = ''; firstWordAt = 0;
      shutUp();
      heard.textContent = '';
    }
    if (!isIOS) localStorage.setItem('jarvis_wake', m === 'off' ? '' : '1');
    ui();
    if (m !== 'off') resume();
  }

  btn.addEventListener('click', () => {
    // dotknięcie „odblokowuje” mowę i mikrofon w Safari
    try { speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch { /* ok */ }
    unlockAudio();
    if (needTap) { needTap = false; ui(); startRec(); return; }
    if (speaking) { shutUp(); return; } // stuknięcie w trakcie mówienia = przerwij i słuchaj
    // stuknięcie, gdy coś już powiedziałeś = wyślij od razu (nie czekaj 5 s)
    if (mode === 'talk' && !busy && said()) { clearTimeout(silenceT); submit('stuknięcie'); return; }
    if (mode !== 'off') return setMode('off');
    fails = 0;
    if (isIOS) {
      heard.textContent = 'Mów śmiało – odpowiem po 5 s ciszy albo od razu po „działaj Jarvis”.';
      setMode('talk');
    } else {
      setMode('wake');
      speak('Nasłuch włączony. Powiedz: cześć Jarvis.');
    }
  });

  ui();
  // Wznowienie po odświeżeniu (komputer pamięta zgodę na mikrofon)
  if (localStorage.getItem('jarvis_wake') && !isIOS) setTimeout(() => setMode('wake'), 1200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
})();
