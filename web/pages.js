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
              <button class="task__check" aria-label="Zrobione: ${esc(t.text)}" style="color:var(--surface)">${CHECK}</button>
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
    const { docs, types } = await api('/api/kb');
    const counts = {};
    for (const d of docs) counts[d.type] = (counts[d.type] || 0) + 1;
    const typeOpts = Object.entries(types).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

    el.innerHTML = `
      ${head('Baza wiedzy', 'Prompty, skille, aplikacje i dokumenty, z których Jarvis korzysta w rozmowie.')}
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

    const listEl = el.querySelector('#kbList');
    const renderList = (items, snippets = false) => {
      const shown = items.filter((d) => !kbFilter || d.type === kbFilter);
      listEl.innerHTML = shown.length ? shown.map((d) => `
        <a class="kb-item" href="#/wiedza/${d.id}">
          <span class="kb-item__type">${esc(types[d.type] || d.type)}</span>
          <span class="kb-item__title">${esc(d.title)}</span>
          <span class="kb-item__preview">${esc(snippets ? d.snippet : d.preview)}</span>
          ${d.tags?.length ? `<span class="kb-item__tags">${d.tags.map((t) => `#${esc(t)}`).join(' ')}</span>` : ''}
        </a>`).join('') : `<p class="empty">${docs.length ? 'Nic tu nie pasuje.' : 'Baza jest pusta. Kliknij „+ Dodaj” i wklej pierwszy prompt albo wgraj pliki. Możesz też napisać do Jarvisa: „zapamiętaj ten prompt: …”.'}</p>`;
    };
    renderList(docs);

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

  window.JarvisPages = { wydatki, zadania, notatki, wiedza, pamiec };
})();
