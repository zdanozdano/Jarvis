// Podstrony panelu: Wydatki, Zadania, Notatki, Baza wiedzy, Pamięć.
// Korzysta z pomocników z app.js (api, esc, zl, hhmm, MONTHS, DAYS, CAT_COLORS, plural, send).
(() => {
  const MONTH_NAMES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const monthLabel = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  };
  const thisMonth = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const dayLabel = (d) => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const readFile = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsText(file);
  });
  const head = (title, meta = '') => `<header class="sub__head"><h1>${title}</h1>${meta ? `<p class="sub__meta">${meta}</p>` : ''}</header>`;
  const toast = (msg) => typeOut(msg);

  // ---------- Wydatki ----------
  let month = null;
  async function wydatki(el) {
    month ||= thisMonth();
    const { expenses, months } = await api(`/api/expenses?month=${month}`);
    if (!months.includes(month)) months.unshift(month);
    months.sort().reverse();
    const total = expenses.reduce((s, e) => s + e.amount, 0);
    const byCat = {};
    for (const e of expenses) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const [whole, frac] = zl(total).split(',');

    const groups = [];
    for (const e of expenses) {
      const d = new Date(e.at);
      const k = d.toDateString();
      if (!groups.length || groups.at(-1).k !== k) groups.push({ k, d, items: [] });
      groups.at(-1).items.push(e);
    }

    el.innerHTML = `
      ${head('Wydatki', `${expenses.length} ${plural(expenses.length, 'pozycja', 'pozycje', 'pozycji')}`)}
      <div class="chips" role="tablist">${months.map((m) => `<button class="chip ${m === month ? 'chip--on' : ''}" data-month="${m}">${monthLabel(m)}</button>`).join('')}</div>
      <section class="sub__grid">
        <div>
          <p class="money__total">${whole}<small>,${frac} zł</small></p>
          <p class="money__week">${monthLabel(month)}${expenses.some((e) => e.business) ? ` · firmowe ${zl(expenses.filter((e) => e.business).reduce((s, e) => s + e.amount, 0))} zł` : ''}</p>
          ${cats.length ? `
            <div class="money__bar">${cats.map(([c, v], i) => `<span style="flex:${v};background:${CAT_COLORS[c] || CAT_COLORS.inne};animation-delay:${i * 80}ms"></span>`).join('')}</div>
            <ul class="money__legend">${cats.map(([c, v]) => `<li><i style="background:${CAT_COLORS[c] || CAT_COLORS.inne}"></i>${esc(c)}<b>${zl(v)}</b></li>`).join('')}</ul>` : ''}
          <div class="import">
            <label class="btn-ghost">Importuj z pliku (CSV / JSON)<input type="file" accept=".csv,.json,.txt" id="expImport" hidden></label>
            <p class="hint">Eksport z Twojej aplikacji albo wyciąg z banku. Rozpoznaję kolumny: data, kwota, opis, kategoria. Duplikaty pomijam.</p>
          </div>
        </div>
        <div>
          ${groups.length ? groups.map((g) => `
            <h3 class="day">${dayLabel(g.d)}</h3>
            <ul class="rows">${g.items.map((e) => `
              <li class="row">
                <i class="dot" style="background:${CAT_COLORS[e.category] || CAT_COLORS.inne}"></i>
                <span class="row__main">${esc(e.desc)}<small>${esc(e.category)}${e.business ? ' · firmowy' : ''}</small></span>
                <b class="row__amount">${zl(e.amount)} zł</b>
                <button class="row__del" data-del="${e.id}" aria-label="Usuń wydatek">×</button>
              </li>`).join('')}</ul>`).join('') : `<p class="empty">Brak wydatków w tym miesiącu. Napisz np. <code data-try="wydatek 45 zł obiad">wydatek 45 zł obiad</code> albo zaimportuj plik.</p>`}
        </div>
      </section>`;

    el.querySelectorAll('[data-month]').forEach((b) => (b.onclick = () => { month = b.dataset.month; wydatki(el); }));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      if (!confirm('Usunąć ten wydatek?')) return;
      await api(`/api/items/${b.dataset.del}`, null, 'DELETE');
      wydatki(el);
    }));
    el.querySelector('#expImport').onchange = async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      try {
        const r = await api('/api/import/expenses', { text: await readFile(file) });
        toast(`📥 ${file.name}: dodano ${r.added}, pominięto duplikatów ${r.duplicates}${r.skipped ? `, nieczytelnych wierszy ${r.skipped}` : ''}.`);
        month = null;
        wydatki(el);
      } catch (e) {
        toast(e.message);
      }
    };
  }

  // ---------- Zadania ----------
  async function zadania(el) {
    const { open, done } = await api('/api/tasks');
    el.innerHTML = `
      ${head('Zadania', `${open.length} otwartych · ${done.length} zrobionych`)}
      <section class="sub__grid">
        <div>
          <h3 class="day">Do zrobienia</h3>
          <ul class="tasks">${open.length ? open.map((t) => `
            <li class="task" data-id="${t.id}">
              <button class="task__check" aria-label="Zrobione: ${esc(t.text)}" style="color:#fff">${CHECK}</button>
              <span class="task__text">${esc(t.text)}</span>
              <button class="row__del" data-del="${t.id}" aria-label="Usuń zadanie">×</button>
            </li>`).join('') : `<li class="empty">Czysto. Dodaj: <code data-try="zadanie: ">zadanie: …</code></li>`}</ul>
        </div>
        <div>
          <h3 class="day">Zrobione</h3>
          <ul class="tasks">${done.length ? done.map((t) => `
            <li class="task task--done"><span class="task__check">${CHECK}</span><span class="task__text">${esc(t.text)}</span>
            <span class="task__num">${t.doneAt ? new Date(t.doneAt).toLocaleDateString('pl-PL') : ''}</span></li>`).join('') : '<li class="empty">Jeszcze nic.</li>'}</ul>
        </div>
      </section>`;
    el.querySelectorAll('.task__check[aria-label]').forEach((b) => (b.onclick = async () => {
      const li = b.closest('.task');
      li.classList.add('task--done');
      await api(`/api/tasks/${li.dataset.id}/done`, {});
      setTimeout(() => { zadania(el); refresh().catch(() => {}); }, 500);
    }));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      await api(`/api/items/${b.dataset.del}`, null, 'DELETE');
      zadania(el);
    }));
  }

  // ---------- Notatki ----------
  async function notatki(el) {
    const { notes } = await api('/api/notes');
    el.innerHTML = `
      ${head('Notatki', `${notes.length}`)}
      <form class="composer" id="noteForm">
        <textarea id="noteText" rows="3" placeholder="Nowa notatka…"></textarea>
        <button class="btn-ghost" type="submit">Zapisz</button>
      </form>
      <ul class="rows">${notes.length ? notes.map((n) => `
        <li class="row row--note">
          <span class="row__main">${esc(n.text)}<small>${new Date(n.at).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</small></span>
          <button class="row__del" data-del="${n.id}" aria-label="Usuń notatkę">×</button>
        </li>`).join('') : '<li class="empty">Brak notatek.</li>'}</ul>`;
    el.querySelector('#noteForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const text = el.querySelector('#noteText').value.trim();
      if (!text) return;
      await api('/api/notes', { text });
      notatki(el);
    };
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      if (!confirm('Usunąć notatkę?')) return;
      await api(`/api/items/${b.dataset.del}`, null, 'DELETE');
      notatki(el);
    }));
  }

  // ---------- Baza wiedzy ----------
  let kbFilter = '';
  async function wiedza(el, docId) {
    if (docId) return wiedzaDoc(el, docId);
    const [{ docs, types }, gh] = await Promise.all([api('/api/kb'), api('/api/github')]);
    const counts = {};
    for (const d of docs) counts[d.type] = (counts[d.type] || 0) + 1;
    const typeOpts = Object.entries(types).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

    el.innerHTML = `
      ${head('Baza wiedzy', 'Prompty, skille, aplikacje i dokumenty, z których Jarvis korzysta w rozmowie.')}
      <div class="gh ${gh.lastError ? 'gh--err' : ''}">
        <svg class="gh__icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
        <span class="gh__text">${!gh.enabled
          ? 'GitHub niepodłączony – dodaj <code>GITHUB_TOKEN</code> w Renderze, a Jarvis sam wczyta Twoje projekty.'
          : gh.lastError
            ? esc(gh.lastError)
            : gh.lastSync
              ? `GitHub: ${gh.repos} ${plural(gh.repos, 'projekt', 'projekty', 'projektów')} · odświeżone ${new Date(gh.lastSync).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · samo co 3 h`
              : 'GitHub podłączony – pierwsze wczytywanie za chwilę.'}</span>
        ${gh.enabled ? '<button class="btn-ghost" id="ghSync" type="button">Odśwież teraz</button>' : ''}
        ${gh.hidden?.length ? `<details class="gh__hidden"><summary>Ukryte projekty · ${gh.hidden.length}</summary>${gh.hidden.map((n) => `<span class="gh__hid">${esc(n.split('/')[1] || n)} <button class="btn-ghost" type="button" data-unhide="${esc(n)}">Przywróć</button></span>`).join('')}</details>` : ''}
      </div>
      <div class="kb-bar">
        <input type="search" id="kbSearch" placeholder="Szukaj w bazie wiedzy…" autocomplete="off">
        <button class="btn-primary btn-wide" id="kbAddBtn" type="button">+ Dodaj</button>
      </div>
      <form class="composer composer--kb" id="kbForm" hidden>
        <div class="composer__row">
          <input id="kbTitle" placeholder="Tytuł, np. „Prompt do postów na Instagram”">
          <select id="kbType"><option value="">Rodzaj: wykryj sam</option>${typeOpts}</select>
        </div>
        <input id="kbTags" placeholder="Tagi po przecinku, np. instagram, marketing">
        <textarea id="kbContent" rows="8" placeholder="Wklej treść: prompt, SKILL.md, opis aplikacji, instrukcję…"></textarea>
        <div class="composer__row">
          <label class="btn-ghost">…albo wgraj pliki (.md, .txt, .json, .csv)<input type="file" id="kbFiles" multiple accept=".md,.txt,.json,.csv,.html,.js,.ts,.py,.yaml,.yml" hidden></label>
          <button class="btn-primary btn-wide" type="submit">Zapisz</button>
        </div>
      </form>
      <div class="chips">
        <button class="chip ${!kbFilter ? 'chip--on' : ''}" data-type="">Wszystko · ${docs.length}</button>
        ${Object.entries(types).filter(([k]) => counts[k]).map(([k, v]) => `<button class="chip ${kbFilter === k ? 'chip--on' : ''}" data-type="${k}">${v} · ${counts[k]}</button>`).join('')}
      </div>
      <div class="kb-list" id="kbList"></div>`;

    const ghBtn = el.querySelector('#ghSync');
    if (ghBtn) ghBtn.onclick = async () => {
      ghBtn.disabled = true;
      ghBtn.textContent = 'Czytam repozytoria…';
      try {
        const r = await api('/api/github/sync', {});
        toast('🐙 ' + r.message);
      } catch (e) {
        toast(e.message);
      }
      wiedza(el);
    };
    const listEl = el.querySelector('#kbList');
    const renderList = (items, snippets = false) => {
      const shown = items.filter((d) => !kbFilter || d.type === kbFilter);
      listEl.innerHTML = shown.length ? shown.map((d) => `
        <a class="kb-item" href="#/wiedza/${d.id}">
          <button class="kb-item__del" type="button" data-kbdel="${d.id}" data-title="${esc(d.title)}" aria-label="Usuń ${esc(d.title)}" title="Usuń">×</button>
          <span class="kb-item__type">${esc(types[d.type] || d.type)}</span>
          <span class="kb-item__title">${esc(d.title)}</span>
          <span class="kb-item__preview">${esc(snippets ? d.snippet : d.preview)}</span>
          ${d.tags?.length ? `<span class="kb-item__tags">${d.tags.map((t) => `#${esc(t)}`).join(' ')}</span>` : ''}
        </a>`).join('') : `<p class="empty">${docs.length ? 'Nic tu nie pasuje.' : 'Baza jest pusta. Kliknij „+ Dodaj” i wklej pierwszy prompt albo wgraj pliki. Możesz też napisać do Jarvisa: „zapamiętaj ten prompt: …”.'}</p>`;
    };
    renderList(docs);
    // Usuwanie prosto z listy (× w rogu karty)
    listEl.onclick = async (ev) => {
      const b = ev.target.closest('[data-kbdel]');
      if (!b) return;
      ev.preventDefault();
      ev.stopPropagation();
      const gh = b.dataset.title.includes('(GitHub');
      if (!confirm(`Usunąć „${b.dataset.title}” z Jarvisa?${gh ? '\n\nProjekt nie wróci przy odświeżaniu GitHuba (przywrócisz go w karcie GitHub u góry).' : ''}`)) return;
      await api(`/api/kb/${b.dataset.kbdel}`, null, 'DELETE');
      toast('🗑️ Usunięte.');
      wiedza(el);
    };
    el.querySelectorAll('[data-unhide]').forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      b.textContent = 'Przywracam…';
      await api('/api/github/unhide', { repo: b.dataset.unhide });
      wiedza(el);
    }));

    let t;
    el.querySelector('#kbSearch').oninput = (ev) => {
      clearTimeout(t);
      const q = ev.target.value.trim();
      t = setTimeout(async () => {
        if (!q) return renderList(docs);
        const { results } = await api(`/api/kb/search?q=${encodeURIComponent(q)}`);
        renderList(results, true);
      }, 220);
    };
    el.querySelectorAll('[data-type]').forEach((b) => (b.onclick = () => { kbFilter = b.dataset.type; wiedza(el); }));
    const form = el.querySelector('#kbForm');
    el.querySelector('#kbAddBtn').onclick = () => { form.hidden = !form.hidden; if (!form.hidden) el.querySelector('#kbTitle').focus(); };
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const content = el.querySelector('#kbContent').value;
      if (!content.trim()) return toast('Wklej treść albo wgraj plik.');
      await api('/api/kb', { title: el.querySelector('#kbTitle').value, type: el.querySelector('#kbType').value, tags: el.querySelector('#kbTags').value, content });
      toast('🧠 Zapisane w bazie wiedzy. Jarvis już może z tego korzystać.');
      wiedza(el);
    };
    el.querySelector('#kbFiles').onchange = async (ev) => {
      const files = [...ev.target.files];
      let ok = 0;
      for (const f of files) {
        try {
          await api('/api/kb', { title: f.name.replace(/\.[^.]+$/, ''), type: el.querySelector('#kbType').value, tags: el.querySelector('#kbTags').value, content: await readFile(f) });
          ok++;
        } catch (e) { /* pomiń pusty lub zbyt duży plik */ }
      }
      toast(`🧠 Wgrano ${ok} z ${files.length} ${plural(files.length, 'pliku', 'plików', 'plików')} do bazy wiedzy.`);
      wiedza(el);
    };
  }

  async function wiedzaDoc(el, id) {
    const [doc, { types }] = await Promise.all([api(`/api/kb/${id}`), api('/api/kb')]);
    el.innerHTML = `
      <a class="back" href="#/wiedza">← Baza wiedzy</a>
      ${head(esc(doc.title), `${esc(types[doc.type] || doc.type)} · ${doc.content.length.toLocaleString('pl-PL')} znaków · zmieniono ${new Date(doc.updatedAt).toLocaleDateString('pl-PL')}${doc.tags.length ? ' · ' + doc.tags.map((t) => '#' + esc(t)).join(' ') : ''}`)}
      <div class="doc-actions">
        <button class="btn-ghost" id="docCopy">Kopiuj treść</button>
        <button class="btn-ghost" id="docEdit">Edytuj</button>
        <button class="btn-ghost btn-danger" id="docDel">Usuń</button>
      </div>
      <pre class="doc" id="docBody">${esc(doc.content)}</pre>
      <form class="composer" id="docForm" hidden>
        <input id="docTitle" value="${esc(doc.title)}">
        <input id="docTags" value="${esc(doc.tags.join(', '))}" placeholder="Tagi">
        <textarea id="docContent" rows="18">${esc(doc.content)}</textarea>
        <button class="btn-primary btn-wide" type="submit">Zapisz zmiany</button>
      </form>`;
    el.querySelector('#docCopy').onclick = async () => {
      await navigator.clipboard.writeText(doc.content).catch(() => {});
      toast('📋 Skopiowane.');
    };
    el.querySelector('#docEdit').onclick = () => {
      el.querySelector('#docForm').hidden = false;
      el.querySelector('#docBody').hidden = true;
    };
    el.querySelector('#docForm').onsubmit = async (ev) => {
      ev.preventDefault();
      await api(`/api/kb/${id}`, { title: el.querySelector('#docTitle').value, tags: el.querySelector('#docTags').value, content: el.querySelector('#docContent').value }, 'PUT');
      wiedzaDoc(el, id);
    };
    el.querySelector('#docDel').onclick = async () => {
      if (!confirm('Usunąć ten dokument z bazy wiedzy?')) return;
      await api(`/api/kb/${id}`, null, 'DELETE');
      location.hash = '#/wiedza';
    };
  }

  // ---------- Pamięć ----------
  async function pamiec(el) {
    const { memory } = await api('/api/memory');
    el.innerHTML = `
      ${head('Pamięć', 'Fakty, które Jarvis zapamiętał z rozmów. Używa ich przy każdej odpowiedzi.')}
      <ul class="rows">${memory.length ? memory.map((m) => `
        <li class="row row--note">
          <span class="row__main">${esc(m.text)}<small>${new Date(m.at).toLocaleDateString('pl-PL')}</small></span>
          <button class="row__del" data-del="${m.id}" aria-label="Zapomnij">×</button>
        </li>`).join('') : `<li class="empty">Jarvis jeszcze nic o Tobie nie wie. Napisz do niego np. <code data-try="Mam na imię … i zajmuję się …">Mam na imię … i zajmuję się …</code></li>`}</ul>`;
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      await api(`/api/memory/${b.dataset.del}`, null, 'DELETE');
      pamiec(el);
    }));
  }

  // ---------- Kredyty ----------
  async function kredyty(el) {
    const c = await api('/api/credits');
    const zl = (usd) => `≈ ${(usd * c.usdPln).toLocaleString('pl-PL', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} zł`;
    const usd = (v) => `${v.toLocaleString('pl-PL', { maximumFractionDigits: v < 1 ? 3 : 2, minimumFractionDigits: 2 })} $`;
    const b = c.balance;
    const low = b && b.remainingUsd < 2;
    const max = Math.max(0.0001, ...c.history.map((d) => d.usd));
    el.innerHTML = `
      ${head('Kredyty', 'Ile Jarvis wydaje na mózg AI (Claude API) i ile zostało na koncie.')}
      <section class="credits">
        <div class="credits__main${low ? ' credits__main--low' : ''}">
          ${b ? `
            <span class="credits__label">Zostało (szacunkowo)</span>
            <strong class="credits__big">${usd(b.remainingUsd)}</strong>
            <span class="credits__sub">${zl(b.remainingUsd)} · z ${usd(b.setUsd)} wpisanych ${new Date(b.setAt).toLocaleDateString('pl-PL')}</span>
            <span class="credits__sub">${b.daysLeft != null ? `Przy obecnym tempie starczy na ok. <b>${b.daysLeft} dni</b>.` : 'Za mało danych, żeby policzyć, na ile starczy.'}${low ? ' <b>Czas doładować.</b>' : ''}</span>`
          : `
            <span class="credits__label">Saldo nieznane</span>
            <span class="credits__sub">Wpisz poniżej kwotę, którą widzisz w konsoli Claude – od tej chwili Jarvis będzie odliczał każde zapytanie.</span>`}
        </div>
        <div class="credits__stats">
          <div><span>Dziś</span><b>${usd(c.todayUsd)}</b><small>${zl(c.todayUsd)}</small></div>
          <div><span>Ten miesiąc</span><b>${usd(c.monthUsd)}</b><small>${zl(c.monthUsd)}</small></div>
          <div><span>Średnio dziennie</span><b>${usd(c.avgDailyUsd)}</b><small>ostatnie 7 dni</small></div>
        </div>
        ${c.history.length ? `<div class="credits__chart" aria-label="Wydatki dzienne">${c.history.map((d) => `<i style="height:${Math.max(3, (d.usd / max) * 100)}%" title="${d.date}: ${usd(d.usd)} · ${d.calls} zapytań${d.searches ? ` · ${d.searches} wyszukiwań` : ''}"></i>`).join('')}</div>` : ''}
        <form class="credits__form" id="credForm">
          <label for="credUsd">Saldo z konsoli ($)</label>
          <input id="credUsd" inputmode="decimal" placeholder="np. 10 albo 4,75" value="">
          <button class="btn-primary" type="submit">Zapisz saldo</button>
        </form>
        <div class="voice" id="voiceBox"><p class="credits__sub">Sprawdzam głos ElevenLabs…</p></div>
        <p class="credits__note">Dokładne saldo zawsze zobaczysz w konsoli: <a href="${c.billingUrl}" target="_blank" rel="noopener">platform.claude.com → Billing</a>. Anthropic nie udostępnia salda przez zwykły klucz API, więc Jarvis liczy koszt każdej odpowiedzi sam (tokeny × cennik). Po doładowaniu wpisz nową kwotę. Kurs: 1 $ ≈ ${c.usdPln} zł. Zlecenia dla Claude Code idą z Twojego planu Claude, nie z tych kredytów.</p>
      </section>`;
    voiceSection(el.querySelector('#voiceBox'));
    el.querySelector('#credForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = el.querySelector('#credUsd').value.trim();
      if (!v) return;
      try { await api('/api/credits', { usd: v }); toast('💳 Saldo zapisane.'); kredyty(el); }
      catch (e) { toast(e.message || 'Nie udało się zapisać.'); }
    };
  }

  // Głos ElevenLabs: stan, kredyty i wybór głosu
  async function voiceSection(box) {
    let v;
    try { v = await api('/api/voice'); } catch (e) { box.innerHTML = `<p class="credits__sub">Głos: ${esc(e.message)}</p>`; return; }
    if (!v.enabled) {
      box.innerHTML = `
        <span class="credits__label">Głos Jarvisa</span>
        <p class="credits__sub">Teraz mówi głosem przeglądarki. Wklej klucz API z ElevenLabs (elevenlabs.io → Settings → API Keys), a Jarvis zacznie mówić jego głosem. Klucz zostaje na serwerze – nie pokaże się już w panelu.</p>
        <form class="credits__form" id="keyForm">
          <input id="keyIn" type="password" autocomplete="off" placeholder="Klucz ElevenLabs (sk_…)">
          <button class="btn-primary" type="submit">Podłącz</button>
        </form>`;
      box.querySelector('#keyForm').onsubmit = async (ev) => {
        ev.preventDefault();
        const key = box.querySelector('#keyIn').value.trim();
        if (!key) return;
        try {
          await api('/api/voice/key', { key });
          box.querySelector('#keyIn').value = '';
          toast('🔊 ElevenLabs podłączony.');
          if (window.state) window.state.tts = true;
          document.dispatchEvent(new CustomEvent('jarvis:tts-on'));
          voiceSection(box);
        } catch (e) { toast(e.message); }
      };
      return;
    }
    const u = v.usage;
    const left = u && u.limit ? Math.max(0, u.limit - u.used) : null;
    const opts = v.voices.length ? v.voices : [{ id: v.voiceId, name: 'Domyślny (Daniel)', desc: '' }];
    box.innerHTML = `
      <span class="credits__label">Głos Jarvisa · ElevenLabs</span>
      ${u?.error ? `<p class="credits__sub">⚠️ ${esc(u.error)}</p>` : left != null ? `<p class="credits__sub">Zostało <b>${left.toLocaleString('pl-PL')}</b> z ${u.limit.toLocaleString('pl-PL')} kredytów w tym miesiącu${u.resetAt ? ` (odnowienie ${new Date(u.resetAt).toLocaleDateString('pl-PL')})` : ''} · plan ${esc(u.tier || '')}. Krótka odpowiedź to ok. 50–150 kredytów.</p>` : ''}
      ${v.error ? `<p class="credits__sub">⚠️ ${esc(v.error)}</p>` : ''}
      <div class="credits__form">
        <label for="voiceSel">Głos</label>
        <select id="voiceSel">${opts.map((o) => `<option value="${esc(o.id)}"${o.id === v.voiceId ? ' selected' : ''}>${esc(o.name)}${o.desc ? ` – ${esc(o.desc)}` : ''}</option>`).join('')}</select>
        <button class="btn-ghost" type="button" id="voiceTry">Posłuchaj</button>
        <button class="btn-primary" type="button" id="voiceSave">Zapisz głos</button>
      </div>`;
    const sel = box.querySelector('#voiceSel');
    const audio = new Audio();
    box.querySelector('#voiceTry').onclick = async () => {
      try {
        await api('/api/voice', { voiceId: sel.value });
        const res = await fetch('/api/tts', { method: 'POST', headers: { Authorization: 'Bearer ' + encodeURIComponent(localStorage.getItem('jarvis_pw') || ''), 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Dzień dobry, szefie. Wszystkie systemy działają. W czym mogę pomóc?' }) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Błąd głosu');
        audio.src = URL.createObjectURL(await res.blob());
        await audio.play();
      } catch (e) { toast(e.message); }
    };
    box.querySelector('#voiceSave').onclick = async () => {
      try { await api('/api/voice', { voiceId: sel.value }); toast('🔊 Głos zapisany.'); } catch (e) { toast(e.message); }
    };
  }

  // ---------- Powiadomienia ----------
  const b64ToBytes = (b64) => {
    const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };
  async function powiadomienia(el) {
    const info = await api('/api/push');
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const reg = supported ? await navigator.serviceWorker.ready.catch(() => null) : null;
    const mine = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
    const devs = info.devices || [];
    let body;
    if (!info.enabled) {
      body = `<p class="push__msg">Powiadomienia nie są jeszcze skonfigurowane na serwerze.</p>`;
    } else if (isIOS && !standalone) {
      body = `
        <div class="push__steps">
          <p><b>Na iPhonie powiadomienia działają tylko z ikonki Jarvisa na ekranie początkowym.</b></p>
          <ol>
            <li>Stuknij <b>Udostępnij</b> (kwadrat ze strzałką) na dole Safari.</li>
            <li>Wybierz <b>„Do ekranu początkowego”</b> → <b>Dodaj</b>.</li>
            <li>Otwórz Jarvisa <b>z tej ikonki</b>, wejdź w Powiadomienia i stuknij „Włącz powiadomienia”.</li>
          </ol>
          <p class="push__small">Wymaga iOS 16.4 lub nowszego.</p>
        </div>`;
    } else if (!supported) {
      body = `<p class="push__msg">Ta przeglądarka nie obsługuje powiadomień. Na iPhonie użyj Safari i ikonki na ekranie początkowym.</p>`;
    } else if (mine) {
      body = `
        <p class="push__msg push__msg--ok">🔔 Powiadomienia są włączone na tym urządzeniu.</p>
        <div class="push__actions">
          <button class="btn-pill" id="pushTest">Wyślij próbne</button>
          <button class="btn-ghost" id="pushOff">Wyłącz na tym urządzeniu</button>
        </div>`;
    } else {
      body = `
        <p class="push__msg">${Notification.permission === 'denied' ? 'Powiadomienia są zablokowane. Włącz je w Ustawieniach iPhone’a → Powiadomienia → Jarvis, potem wróć tutaj.' : 'Stuknij przycisk i pozwól na powiadomienia.'}</p>
        <div class="push__actions"><button class="btn-pill" id="pushOn">Włącz powiadomienia</button></div>`;
    }
    el.innerHTML = `
      ${head('Powiadomienia', 'Jarvis sam napisze na telefon – zamiast Telegrama.')}
      <section class="push">
        ${body}
        <div class="push__info">
          <p>Co będzie przychodzić:</p>
          <ul>
            <li>☀️ Plan dnia rano o ${esc(info.settings?.briefingTime || '7:30')}</li>
            <li>🌙 Podsumowanie wieczorem o ${esc(info.settings?.summaryTime || '21:00')}</li>
            <li>⏰ Przypomnienia o ustawionej godzinie i 📅 spotkania 15 min wcześniej</li>
          </ul>
          <p class="push__small">Urządzenia z włączonymi powiadomieniami: ${devs.length ? devs.map((d) => `${esc(d.device)} (od ${new Date(d.at).toLocaleDateString('pl-PL')})`).join(', ') : 'brak'}.
          ${info.telegram ? 'Gdy powiadomienia są włączone, Telegram nie dostaje już tych wiadomości (zostaje jako zapas).' : ''}</p>
        </div>
      </section>`;
    const on = el.querySelector('#pushOn');
    if (on) on.onclick = async () => {
      on.disabled = true;
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { toast('Bez zgody na powiadomienia nie da rady.'); return powiadomienia(el); }
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.publicKey) });
        await api('/api/push/subscribe', { subscription: sub.toJSON() });
        await api('/api/push/test', {}).catch(() => {});
        toast('🔔 Włączone. Powinno przyjść próbne powiadomienie.');
      } catch (e) { toast('Nie udało się: ' + (e.message || e)); }
      powiadomienia(el);
    };
    const test = el.querySelector('#pushTest');
    if (test) test.onclick = async () => {
      try { await api('/api/push/test', {}); toast('Wysłane – sprawdź telefon.'); } catch (e) { toast(e.message); }
    };
    const off = el.querySelector('#pushOff');
    if (off) off.onclick = async () => {
      await api('/api/push/unsubscribe', { endpoint: mine.endpoint }).catch(() => {});
      await mine.unsubscribe().catch(() => {});
      toast('Wyłączone na tym urządzeniu.');
      powiadomienia(el);
    };
  }

  // ---------- Rozmowa ----------
  let chatEl = null;
  const bubble = (m) => `
    <li class="msg msg--${m.role === 'user' ? 'me' : 'bot'}${m.pending ? ' msg--pending' : ''}">
      ${m.files?.length ? `<div class="msg__files">${m.files.map((f) => /^image\//.test(f.mime || '') && f.src ? `<a href="${esc(f.src)}" target="_blank" rel="noopener"><img src="${esc(f.src)}" alt="${esc(f.name)}" loading="lazy"></a>` : `<a class="msg__file" href="${esc(f.src || '#')}" target="_blank" rel="noopener">📄 ${esc(f.name)}</a>`).join('')}</div>` : ''}
      <p class="msg__text">${m.pending && m.role !== 'user' ? '<span class="dots"><i></i><i></i><i></i></span>' : esc(/^\(wysłałem (załącznik|\d+ załączniki)\)$/.test(m.text) && m.files?.length ? '' : m.text)}</p>
      <small class="msg__meta">${m.at ? hhmm(new Date(m.at)) : ''}${m.via === 'telegram' ? ' · Telegram' : m.via === 'voice' ? ' · głos' : ''}</small>
    </li>`;
  async function rozmowa(el) {
    chatEl = el;
    const { chat } = await api('/api/chat');
    const parts = [];
    let last = '';
    for (const m of chat) {
      const d = new Date(m.at);
      if (d.toDateString() !== last) { last = d.toDateString(); parts.push(`<li class="msg__day">${dayLabel(d)}</li>`); }
      parts.push(bubble(m));
    }
    el.innerHTML = `
      ${head('Rozmowa', 'Cała historia z Jarvisem – ze strony i z Telegrama. Nic tu nie znika.')}
      <ol class="chat" id="chatList">${parts.length ? parts.join('') : `<li class="empty">Jeszcze nie rozmawialiście. Napisz coś w pasku na dole, np. <code data-try="Co mam dziś do zrobienia?">Co mam dziś do zrobienia?</code></li>`}</ol>`;
    requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight }));
  }
  // Natychmiast pokazuje wysłaną wiadomość i „pisze…”, zanim przyjdzie odpowiedź
  rozmowa.pending = (text, files = []) => {
    const list = chatEl?.querySelector('#chatList');
    if (!list) return;
    list.querySelector('.empty')?.remove();
    list.insertAdjacentHTML('beforeend', bubble({ role: 'user', text, files, at: new Date().toISOString(), pending: true }) + bubble({ role: 'assistant', pending: true }));
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  };

  // ---------- Klienci: CRM w pamięci Jarvisa, płatności, poczta ----------
  const fileToB64 = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  const dmy = (k) => (k ? k.split('-').reverse().join('.') : '');
  const ago = (iso) => (iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const kw = (n) => `${Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;

  async function klienci(el) {
    let d;
    try { d = await api('/api/klienci'); } catch (e) { el.innerHTML = head('Klienci') + `<p class="empty">${esc(e.message)}</p>`; return; }
    const open = d.payments.filter((p) => p.status === 'open');
    const sumOpen = open.reduce((n, p) => n + p.amount, 0);
    const draftsList = d.outbox.filter((m) => m.status !== 'sent');
    const sent = d.outbox.filter((m) => m.status === 'sent').slice(0, 15);
    el.innerHTML = head('Klienci', 'CRM w pamięci Jarvisa · płatności · maile') + `
      <section class="kl">
        <div class="kl__box">
          <span class="credits__label">CRM w pamięci Jarvisa</span>
          <p class="credits__sub">Jarvis czyta dane z Twoich CRM-ów wprost: firmy, osoby, telefony (od kogo), e-maile, notatki, zadania i spotkania. Pytaj go np. „kto z Krakowa ma telefon?”, „co wiem o firmie X?”, „napisz maila do…”.</p>
          ${d.crm.length ? `<ul class="kl__list">${d.crm.map((c) => `
            <li><div><span><b>${esc(c.name)}</b></span> <small>${c.kind === 'supabase' ? '🟢 na żywo' : c.kind === 'csv' ? 'CSV' : 'kopia OVB CRM'} · stan z ${esc(ago(c.updatedAt))}</small>
              <small>${c.counts.firmy} firm/kontaktów · ${c.counts.telefony} telefonów · ${c.counts.zadania} otwartych zadań · ${c.counts.wydarzenia} spotkań</small>
              ${c.lastError ? `<small class="kl__err">⚠️ ${esc(c.lastError)}</small>` : ''}</div>
              <span>${c.kind === 'supabase' ? `<button class="btn-ghost" data-crmsync="${c.id}">Odśwież</button>` : ''}<button class="btn-ghost" data-crmdel="${c.id}">Usuń</button></span></li>`).join('')}</ul>` : '<p class="empty">Jeszcze nic nie wgrane.</p>'}
          <form class="credits__form" id="crmFile">
            <input id="crmName" placeholder="Nazwa, np. OVB CRM" value="${d.crm.length ? '' : 'OVB CRM'}">
            <label class="btn-primary kl__pick">Wgraj kopię (JSON) albo CSV<input type="file" id="crmIn" accept=".json,.csv,.txt,application/json,text/csv" hidden></label>
          </form>
          <p class="credits__note">Kopia z OVB CRM: Ustawienia → Kopia zapasowa → Pobierz. Wgranie pliku o tej samej nazwie podmienia dane. CSV z dowolnego arkusza: kolumny typu nazwa/firma, imię, nazwisko, telefon, e-mail, miasto, notatki.</p>
          <details class="kl__more"><summary>Podłącz bazę na żywo (Supabase) – CRM odświeża się sam co 30 min</summary>
            <form class="kl__grid" id="crmSupa">
              <input id="supaName" placeholder="Nazwa" value="OVB CRM (na żywo)">
              <input id="supaUrl" placeholder="https://twojprojekt.supabase.co">
              <input id="supaKey" type="password" autocomplete="off" placeholder="Klucz service_role (Project Settings → API)">
              <select id="supaTable"><option value="dane_aplikacji">dane_aplikacji (logowanie hasłem)</option><option value="stan_agenta">stan_agenta (konta agentów)</option></select>
              <button class="btn-primary" type="submit">Podłącz</button>
            </form>
            <p class="credits__note">Jarvis tylko czyta. Klucz zostaje na serwerze i nie wraca do panelu.</p>
          </details>
        </div>

        <div class="kl__box">
          <span class="credits__label">Płatności klientów</span>
          <p class="credits__sub">${open.length ? `Otwarte: <b>${open.length}</b>, razem <b>${kw(sumOpen)}</b>.` : 'Brak otwartych płatności.'} Przypomnienia: 3 dni przed terminem, w dniu terminu, 3, 7 i 14 dni po.</p>
          ${d.payments.length ? `<ul class="kl__list">${d.payments.slice(0, 40).map((p) => `
            <li class="${p.status === 'paid' ? 'kl__done' : p.daysLeft < 0 ? 'kl__late' : ''}"><div><span><b>${esc(p.client)}</b> · ${kw(p.amount)}${p.description ? ` · ${esc(p.description)}` : ''}</span>
              <small>${p.status === 'paid' ? `✅ zapłacone ${esc(ago(p.paidAt))}` : `termin ${dmy(p.due)} · ${p.daysLeft < 0 ? `${-p.daysLeft} dni po terminie` : p.daysLeft === 0 ? 'dziś' : `za ${p.daysLeft} dni`}`}${p.email ? ` · ${esc(p.email)}` : ' · brak e-maila'}${p.lastReminder ? ` · ostatnie przypomnienie ${esc(ago(p.lastReminder))}` : ''}</small></div>
              <span>${p.status === 'open' ? `${p.email ? `<button class="btn-ghost" data-payremind="${p.id}">Przypomnij</button>` : ''}<button class="btn-ghost" data-paid="${p.id}">Zapłacone</button>` : ''}<button class="btn-ghost" data-paydel="${p.id}" aria-label="Usuń">✕</button></span></li>`).join('')}</ul>` : ''}
          <form class="kl__grid" id="payForm">
            <input id="payClient" placeholder="Klient" required>
            <input id="payEmail" type="email" placeholder="E-mail klienta">
            <input id="payAmount" inputmode="decimal" placeholder="Kwota (zł)" required>
            <input id="payDue" type="date" required>
            <input id="payDesc" placeholder="Za co (np. strona www – grudzień)">
            <button class="btn-primary" type="submit">Dodaj płatność</button>
          </form>
        </div>

        <div class="kl__box">
          <span class="credits__label">Maile do wysłania ${draftsList.length ? `(${draftsList.length})` : ''}</span>
          ${draftsList.length ? `<ul class="kl__list">${draftsList.map((m) => `
            <li><div><span><b>${esc(m.subject)}</b></span> <small>do ${esc(m.toName ? `${m.toName} <${m.to}>` : m.to)}${m.kind === 'reminder' ? ' · przypomnienie o płatności' : ''}</small>
              <details><summary>Treść</summary><pre class="kl__body">${esc(m.body)}</pre></details>
              ${m.error ? `<small class="kl__err">⚠️ ${esc(m.error)}</small>` : ''}</div>
              <span><button class="btn-primary" data-send="${m.id}">Wyślij</button><button class="btn-ghost" data-odel="${m.id}">Usuń</button></span></li>`).join('')}</ul>
            ${draftsList.length > 1 ? '<button class="btn-primary" id="sendAll">Wyślij wszystkie</button>' : ''}` : '<p class="empty">Brak szkiców. Poproś Jarvisa: „napisz maila do…”.</p>'}
          ${sent.length ? `<details class="kl__more"><summary>Wysłane (${sent.length})</summary><ul class="kl__list">${sent.map((m) => `<li><div>${esc(m.subject)} <small>do ${esc(m.to)} · ${esc(ago(m.sentAt))}</small></div></li>`).join('')}</ul></details>` : ''}
        </div>

        <div class="kl__box">
          <span class="credits__label">Poczta ${d.mail.enabled ? '· ✅ podłączona' : '· niepodłączona'}</span>
          <p class="credits__sub">Maile wychodzą przez Brevo (darmowe 300 maili dziennie): załóż konto na brevo.com, w „Senders” dodaj i potwierdź swój adres, a w „SMTP &amp; API → API Keys” utwórz klucz. ${d.mail.hasKey ? 'Klucz jest zapisany na serwerze.' : ''}</p>
          <form class="kl__grid" id="mailForm">
            <input id="mailKey" type="password" autocomplete="off" placeholder="${d.mail.hasKey ? 'Klucz zapisany – wklej nowy, by zmienić' : 'Klucz API Brevo (xkeysib-…)'}">
            <input id="mailFrom" type="email" placeholder="Twój adres nadawcy" value="${esc(d.mail.fromEmail || '')}">
            <input id="mailName" placeholder="Imię i nazwisko / firma" value="${esc(d.mail.fromName || '')}">
            <textarea id="mailSig" rows="3" placeholder="Podpis (np. telefon, strona)">${esc(d.mail.signature || '')}</textarea>
            <label class="kl__check"><input type="checkbox" id="mailAuto" ${d.mail.autoReminders ? 'checked' : ''}> Wysyłaj przypomnienia o płatnościach automatycznie (bez pytania)</label>
            <span><button class="btn-primary" type="submit">Zapisz</button>${d.mail.enabled ? ' <button class="btn-ghost" type="button" id="mailTest">Wyślij test do siebie</button>' : ''}</span>
          </form>
        </div>
      </section>`;

    const act = async (fn, okMsg) => {
      try { const r = await fn(); toast(r?.done || okMsg || 'Gotowe.'); klienci(el); }
      catch (e) { toast(e.message || 'Nie wyszło.'); }
    };
    el.querySelector('#crmIn').onchange = (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) return toast('Plik większy niż 10 MB.');
      toast(`📥 Wgrywam ${file.name}…`);
      act(async () => {
        const up = await api('/api/files', { name: file.name, mime: file.type || 'application/json', data: await fileToB64(file) }, null, { timeout: 180000 });
        return api('/api/crm/import', { fileId: up.id, name: el.querySelector('#crmName').value.trim() || file.name.replace(/\.[^.]+$/, '') }, null, { timeout: 180000 });
      });
    };
    el.querySelector('#crmSupa').onsubmit = (ev) => {
      ev.preventDefault();
      act(() => api('/api/crm/supabase', { name: el.querySelector('#supaName').value, url: el.querySelector('#supaUrl').value, key: el.querySelector('#supaKey').value, table: el.querySelector('#supaTable').value }));
    };
    el.querySelector('#payForm').onsubmit = (ev) => {
      ev.preventDefault();
      act(() => api('/api/payments', { client: el.querySelector('#payClient').value, email: el.querySelector('#payEmail').value, amount: el.querySelector('#payAmount').value, due: el.querySelector('#payDue').value, description: el.querySelector('#payDesc').value }));
    };
    el.querySelector('#mailForm').onsubmit = (ev) => {
      ev.preventDefault();
      act(() => api('/api/mail', { apiKey: el.querySelector('#mailKey').value.trim(), fromEmail: el.querySelector('#mailFrom').value.trim(), fromName: el.querySelector('#mailName').value, signature: el.querySelector('#mailSig').value, autoReminders: el.querySelector('#mailAuto').checked }));
    };
    el.querySelector('#mailTest')?.addEventListener('click', () => act(() => api('/api/mail/test', {})));
    el.querySelector('#sendAll')?.addEventListener('click', () => act(() => api('/api/outbox/send-all', {})));
    el.onclick = (ev) => {
      const b = ev.target.closest('button[data-crmsync],button[data-crmdel],button[data-paid],button[data-paydel],button[data-payremind],button[data-send],button[data-odel]');
      if (!b) return;
      const ds = b.dataset;
      if (ds.crmsync) act(() => api(`/api/crm/${ds.crmsync}/sync`, {}));
      else if (ds.crmdel) { if (confirm('Usunąć to źródło CRM z pamięci Jarvisa?')) act(() => api(`/api/crm/${ds.crmdel}`, null, 'DELETE')); }
      else if (ds.paid) act(() => api(`/api/payments/${ds.paid}/paid`, {}));
      else if (ds.payremind) act(() => api(`/api/payments/${ds.payremind}/remind`, {}));
      else if (ds.paydel) { if (confirm('Usunąć tę płatność?')) act(() => api(`/api/payments/${ds.paydel}`, null, 'DELETE')); }
      else if (ds.send) { b.disabled = true; act(() => api(`/api/outbox/${ds.send}/send`, {})); }
      else if (ds.odel) act(() => api(`/api/outbox/${ds.odel}`, null, 'DELETE'));
    };
  }

  window.JarvisPages = { rozmowa, wydatki, zadania, notatki, wiedza, pamiec, kredyty, powiadomienia, klienci, rozmowaPending: (t, f) => rozmowa.pending(t, f) };
})();
