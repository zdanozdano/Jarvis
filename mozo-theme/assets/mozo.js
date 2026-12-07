/* MOZO STORE – skrypty motywu. Wszystko korzysta z oficjalnych API Shopify
   (Cart AJAX API, Section Rendering API, Predictive Search, Product Recommendations,
   Customer Privacy API). Bez zależności zewnętrznych. */
(function () {
  'use strict';
  var html = document.documentElement;
  html.classList.remove('no-js');
  var ROUTES = (window.Mozo && window.Mozo.routes) || { cart_add_url: '/cart/add', cart_change_url: '/cart/change', cart_url: '/cart', predictive_search_url: '/search/suggest' };
  var STR = (window.Mozo && window.Mozo.strings) || {};

  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function toast(msg) {
    var t = $('#Toast'); if (!t) return;
    t.textContent = msg; t.classList.add('is-visible');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('is-visible'); }, 2600);
  }

  /* ---------------- szuflady --------------------------------------------- */
  var lastFocus = null;
  function openDrawer(id) {
    var d = document.getElementById(id); if (!d) return;
    lastFocus = document.activeElement;
    d.classList.add('is-open'); d.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    var f = d.querySelector('input[type="search"], [data-autofocus], button, a');
    if (f) setTimeout(function () { f.focus(); }, 60);
    $$('[aria-controls="' + id + '"]').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
  }
  function closeDrawer(d) {
    d.classList.remove('is-open'); d.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    $$('[aria-controls="' + d.id + '"]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (lastFocus) lastFocus.focus();
  }
  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-open-drawer]');
    if (opener) { e.preventDefault(); openDrawer(opener.getAttribute('data-open-drawer')); return; }
    var closer = e.target.closest('[data-close-drawer]');
    if (closer) { e.preventDefault(); closeDrawer(closer.closest('.drawer')); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { var d = $('.drawer.is-open'); if (d) closeDrawer(d); }
  });

  /* ---------------- koszyk (Cart AJAX API + Section Rendering) ----------- */
  function renderCartSections(sections) {
    if (!sections) return;
    if (sections['cart-drawer']) {
      var tmp = document.createElement('div'); tmp.innerHTML = sections['cart-drawer'];
      var fresh = tmp.querySelector('#CartDrawerInner'); var cur = $('#CartDrawerInner');
      if (fresh && cur) cur.replaceWith(fresh);
      var count = fresh ? parseInt(fresh.getAttribute('data-count'), 10) || 0 : 0;
      $$('[data-cart-count]').forEach(function (el) { el.textContent = count; el.hidden = count === 0; });
    }
    if (sections['main-cart']) {
      var t2 = document.createElement('div'); t2.innerHTML = sections['main-cart'];
      var f2 = t2.querySelector('#MainCart'); var c2 = $('#MainCart');
      if (f2 && c2) c2.replaceWith(f2);
    }
  }
  function cartSections() { return $('#MainCart') ? 'cart-drawer,main-cart' : 'cart-drawer'; }

  function changeLine(key, quantity) {
    var wrap = $('#CartDrawerInner'); if (wrap) wrap.setAttribute('aria-busy', 'true');
    return fetch(ROUTES.cart_change_url + '.js', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id: key, quantity: quantity, sections: cartSections(), sections_url: window.location.pathname })
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); })
      .then(function (state) { renderCartSections(state.sections); })
      .catch(function (err) { toast((err && (err.description || err.message)) || STR.cartError || 'Błąd koszyka'); })
      .then(function () { var w = $('#CartDrawerInner'); if (w) w.removeAttribute('aria-busy'); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-line-qty]');
    if (b) {
      e.preventDefault();
      var line = b.closest('[data-line-key]'); var input = line.querySelector('input[name="updates[]"], input[data-qty-input]');
      var q = Math.max(0, (parseInt(input.value, 10) || 0) + parseInt(b.getAttribute('data-line-qty'), 10));
      changeLine(line.getAttribute('data-line-key'), q); return;
    }
    var rm = e.target.closest('[data-line-remove]');
    if (rm) { e.preventDefault(); changeLine(rm.closest('[data-line-key]').getAttribute('data-line-key'), 0); }
  });
  document.addEventListener('change', function (e) {
    var input = e.target.closest('[data-line-key] input[data-qty-input]');
    if (input) changeLine(input.closest('[data-line-key]').getAttribute('data-line-key'), Math.max(0, parseInt(input.value, 10) || 0));
  });

  document.addEventListener('submit', function (e) {
    var form = e.target.closest('form[data-product-form]');
    if (!form) return;
    e.preventDefault();
    var btn = form.querySelector('[type="submit"]'); var msg = form.querySelector('[data-form-msg]');
    if (btn) { btn.classList.add('is-loading'); btn.setAttribute('aria-busy', 'true'); }
    if (msg) msg.textContent = '';
    var fd = new FormData(form);
    fd.append('sections', 'cart-drawer');
    fd.append('sections_url', window.location.pathname);
    fetch(ROUTES.cart_add_url + '.js', { method: 'POST', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: fd })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || j.status) throw j; return j; }); })
      .then(function (res) { renderCartSections(res.sections); openDrawer('CartDrawer'); })
      .catch(function (err) { var t = (err && (err.description || err.message)) || STR.cartError || 'Nie udało się dodać do koszyka'; if (msg) msg.textContent = t; else toast(t); })
      .then(function () { if (btn) { btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy'); } });
  });

  /* ---------------- produkt: warianty ------------------------------------- */
  $$('[data-product]').forEach(function (root) {
    var dataEl = root.querySelector('[data-product-json]'); if (!dataEl) return;
    var product = JSON.parse(dataEl.textContent);
    var form = root.querySelector('form[data-product-form]');
    var idInput = form && form.querySelector('input[name="id"]');
    var btn = form && form.querySelector('[type="submit"]');
    var priceEl = root.querySelector('[data-price]');
    var notify = root.querySelector('[data-notify]');
    var notifyVariant = root.querySelector('[data-notify-variant]');
    var fmt = new Intl.NumberFormat(html.lang || 'pl', { style: 'currency', currency: (window.Mozo && window.Mozo.currency) || 'PLN' });

    function selected() {
      return $$('fieldset[data-option-index]', root).map(function (fs) {
        var c = fs.querySelector('input:checked'); return c ? c.value : null;
      });
    }
    function update() {
      var opts = selected();
      var v = product.variants.find(function (x) { return x.options.every(function (o, i) { return o === opts[i]; }); });
      $$('fieldset[data-option-index]', root).forEach(function (fs) {
        var idx = +fs.getAttribute('data-option-index');
        var label = fs.querySelector('[data-selected-value]'); if (label) label.textContent = opts[idx] || '';
        $$('input', fs).forEach(function (inp) {
          var test = opts.slice(); test[idx] = inp.value;
          var ok = product.variants.some(function (x) { return x.available && x.options.every(function (o, i) { return o === test[i]; }); });
          inp.nextElementSibling.classList.toggle('is-unavailable', !ok);
        });
      });
      if (!v) {
        if (btn) { btn.disabled = true; btn.textContent = STR.unavailable || 'Niedostępne'; }
        return;
      }
      if (idInput) idInput.value = v.id;
      if (btn) { btn.disabled = !v.available; btn.textContent = v.available ? (STR.addToCart || 'Dodaj do koszyka') : (STR.soldOut || 'Wyprzedane'); }
      if (notify) notify.hidden = v.available;
      if (notifyVariant) notifyVariant.value = product.title + ' / ' + v.title;
      if (priceEl) {
        var sale = v.compare_at_price && v.compare_at_price > v.price;
        priceEl.classList.toggle('price--sale', !!sale);
        var cur = priceEl.querySelector('.price__current'); if (cur) cur.textContent = fmt.format(v.price / 100);
        var cmp = priceEl.querySelector('s'); if (cmp) { cmp.textContent = sale ? fmt.format(v.compare_at_price / 100) : ''; cmp.hidden = !sale; }
      }
      if (v.featured_media) {
        var fig = root.querySelector('[data-media-id="' + v.featured_media.id + '"]');
        var gal = root.querySelector('.product__gallery');
        if (fig && gal) { if (window.innerWidth < 990) gal.scrollTo({ left: fig.offsetLeft - gal.offsetLeft, behavior: 'smooth' }); }
      }
      var sticky = $('[data-sticky-price]'); if (sticky) sticky.textContent = fmt.format(v.price / 100);
      var url = new URL(window.location.href); url.searchParams.set('variant', v.id);
      window.history.replaceState({}, '', url.toString());
    }
    root.addEventListener('change', function (e) { if (e.target.closest('fieldset[data-option-index]')) update(); });

    var qty = root.querySelector('.qty');
    if (qty) qty.addEventListener('click', function (e) {
      var b = e.target.closest('[data-qty]'); if (!b) return;
      var input = qty.querySelector('input'); input.value = Math.max(1, (parseInt(input.value, 10) || 1) + parseInt(b.getAttribute('data-qty'), 10));
    });

    var stickyBar = $('.sticky-atc');
    if (stickyBar && btn && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (ents) { stickyBar.classList.toggle('is-visible', !ents[0].isIntersecting && ents[0].boundingClientRect.top < 0); }).observe(btn);
      stickyBar.querySelector('button').addEventListener('click', function () { btn.click(); });
    }
  });

  /* ---------------- rekomendacje produktów -------------------------------- */
  $$('[data-recommendations]').forEach(function (el) {
    var url = el.getAttribute('data-url'); if (!url) return;
    var load = function () {
      fetch(url).then(function (r) { return r.text(); }).then(function (t) {
        var tmp = document.createElement('div'); tmp.innerHTML = t;
        var inner = tmp.querySelector('[data-recommendations]');
        if (inner && inner.innerHTML.trim()) el.innerHTML = inner.innerHTML; else el.remove();
      }).catch(function () {});
    };
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); load(); } }, { rootMargin: '400px' });
      io.observe(el);
    } else load();
  });

  /* ---------------- wyszukiwarka podpowiadająca --------------------------- */
  var ps = $('[data-predictive-input]');
  if (ps) {
    var out = $('#PredictiveResults'); var timer;
    ps.addEventListener('input', function () {
      clearTimeout(timer);
      var q = ps.value.trim();
      if (q.length < 2) { out.innerHTML = ''; return; }
      timer = setTimeout(function () {
        fetch(ROUTES.predictive_search_url + '?q=' + encodeURIComponent(q) + '&resources[type]=product,collection,page&resources[limit]=6&section_id=predictive-search')
          .then(function (r) { return r.text(); })
          .then(function (t) { var tmp = document.createElement('div'); tmp.innerHTML = t; var res = tmp.querySelector('#PredictiveInner'); out.innerHTML = res ? res.innerHTML : ''; })
          .catch(function () {});
      }, 220);
    });
  }

  /* ---------------- filtry kolekcji: auto-submit -------------------------- */
  $$('form[data-facets]').forEach(function (f) {
    f.addEventListener('change', function (e) { if (e.target.matches('input[type="checkbox"], select')) f.requestSubmit ? f.requestSubmit() : f.submit(); });
  });
  $$('[data-sort]').forEach(function (s) {
    s.addEventListener('change', function () { var u = new URL(window.location.href); u.searchParams.set('sort_by', s.value); u.searchParams.delete('page'); window.location.href = u.toString(); });
  });
  var ft = $('[data-facets-toggle]');
  if (ft) ft.addEventListener('click', function () { var f = $('.facets'); var o = f.classList.toggle('is-open'); ft.setAttribute('aria-expanded', o); });

  /* ---------------- odliczanie do dropu ------------------------------------ */
  $$('[data-countdown]').forEach(function (el) {
    var target = Date.parse(el.getAttribute('data-countdown'));
    if (isNaN(target)) { el.hidden = true; return; }
    var parts = { d: el.querySelector('[data-d]'), h: el.querySelector('[data-h]'), m: el.querySelector('[data-m]'), s: el.querySelector('[data-s]') };
    var live = el.closest('section') && el.closest('section').querySelector('[data-drop-live]');
    function pad(n) { return n < 10 ? '0' + n : '' + n; }
    function tick() {
      var diff = Math.max(0, target - Date.now());
      var s = Math.floor(diff / 1000);
      parts.d.textContent = pad(Math.floor(s / 86400)); parts.h.textContent = pad(Math.floor(s % 86400 / 3600));
      parts.m.textContent = pad(Math.floor(s % 3600 / 60)); parts.s.textContent = pad(s % 60);
      if (diff <= 0) { clearInterval(iv); el.hidden = true; if (live) live.hidden = false; }
    }
    var iv = setInterval(tick, 1000); tick();
  });

  /* ---------------- animacje przy przewijaniu ----------------------------- */
  if ('IntersectionObserver' in window) {
    var rio = new IntersectionObserver(function (ents) {
      ents.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); rio.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach(function (el) { rio.observe(el); });
  } else $$('.reveal').forEach(function (el) { el.classList.add('is-in'); });

  /* ---------------- zgody cookies (Shopify Customer Privacy API) ---------- */
  var banner = $('#CookieBanner');
  if (banner) {
    var api = null;
    var show = function () { banner.classList.add('is-open'); };
    var hide = function () { banner.classList.remove('is-open', 'show-prefs'); };
    var save = function (c) {
      var done = function () { hide(); toast(STR.consentSaved || 'Zapisano ustawienia cookies'); };
      if (api && api.setTrackingConsent) {
        api.setTrackingConsent({ analytics: !!c.analytics, marketing: !!c.marketing, preferences: !!c.preferences, headlessStorefront: false }, done);
      } else {
        // API niedostępne (np. podgląd lokalny) – zapis lokalny, aby baner nie wracał.
        try { localStorage.setItem('mozo-consent', JSON.stringify(c)); } catch (e) {}
        done();
      }
    };
    banner.addEventListener('click', function (e) {
      var a = e.target.closest('[data-consent]'); if (!a) return;
      var kind = a.getAttribute('data-consent');
      if (kind === 'all') save({ analytics: true, marketing: true, preferences: true });
      if (kind === 'none') save({ analytics: false, marketing: false, preferences: false });
      if (kind === 'prefs') banner.classList.toggle('show-prefs');
      if (kind === 'save') save({
        analytics: $('#ConsentAnalytics', banner).checked,
        marketing: $('#ConsentMarketing', banner).checked,
        preferences: $('#ConsentPreferences', banner).checked
      });
    });
    $$('[data-open-consent]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (api && api.currentVisitorConsent) {
          var cv = api.currentVisitorConsent() || {};
          $('#ConsentAnalytics', banner).checked = cv.analytics === 'yes';
          $('#ConsentMarketing', banner).checked = cv.marketing === 'yes';
          $('#ConsentPreferences', banner).checked = cv.preferences === 'yes';
        }
        banner.classList.add('show-prefs'); show();
      });
    });
    var init = function () {
      api = window.Shopify && window.Shopify.customerPrivacy;
      if (api && api.shouldShowBanner) { if (api.shouldShowBanner()) show(); }
      else { var stored = null; try { stored = localStorage.getItem('mozo-consent'); } catch (e) {} if (!stored) show(); }
    };
    if (window.Shopify && window.Shopify.loadFeatures) {
      window.Shopify.loadFeatures([{ name: 'consent-tracking-api', version: '0.1' }], function (err) { if (err) { if (window.console) console.warn(err); } init(); });
    } else init();
  }
})();
