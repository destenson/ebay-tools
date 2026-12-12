// ==UserScript==
// @name         eBay Screener
// @namespace    https://github.com/destenson/ebay-tools
// @homepageURL  https://github.com/destenson/ebay-tools
// @updateURL    https://raw.githubusercontent.com/destenson/ebay-tools/main/screener/ebay-screener.user.js
// @downloadURL  https://raw.githubusercontent.com/destenson/ebay-tools/main/screener/ebay-screener.user.js
// @version      0.1.1
// @description  Hide eBay search results you don't want: weak sellers, unwanted conditions, junk keywords, far-away locations, and listings over your price.
// @match        https://*.ebay.com/*
// @match        https://*.ebay.co.uk/*
// @match        https://*.ebay.ca/*
// @match        https://*.ebay.com.au/*
// @match        https://*.ebay.de/*
// @match        https://*.ebay.fr/*
// @match        https://*.ebay.it/*
// @match        https://*.ebay.es/*
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ---------- Settings ----------

  const DEFAULTS = {
    enabled: true,
    mode: 'hide', // 'hide' removes from view, 'dim' greys out with the reason shown
    minFeedbackPct: 98.5,
    minFeedbackCount: 50,
    blockedSellers: [],
    blockedCountries: [], // e.g. ["China", "Hong Kong"]
    blockedKeywords: ['for parts', 'not working', 'read description', 'box only', 'empty box', 'as is', 'as-is', 'untested', 'broken', 'cracked', 'locked', 'parts only', 'no power', 'replica'],
    requiredKeywords: [], // every one of these must appear in the title
    hideConditions: ['For parts or not working'],
    maxTotalPrice: 0, // 0 = no limit (price + shipping)
    minTotalPrice: 0,
    hideAuctions: false,
    hideBuyItNow: false,
    hideSponsored: true,
    requireFreeReturns: false,
    hideUnknownSeller: false, // hide listings whose seller info can't be read
    markDeals: true, // tag listings priced well below the median of what's left
  };

  const hasGM = typeof GM_getValue === 'function';
  function loadSettings() {
    let raw;
    try {
      raw = hasGM ? GM_getValue('settings', null) : localStorage.getItem('ebayScreenerSettings');
      if (typeof raw === 'string') raw = JSON.parse(raw);
    } catch (e) { raw = null; }
    return Object.assign({}, DEFAULTS, raw || {});
  }
  function saveSettings(s) {
    if (hasGM) GM_setValue('settings', s);
    else localStorage.setItem('ebayScreenerSettings', JSON.stringify(s));
  }

  // ---------- Parsing ----------

  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  function parseMoney(s) {
    if (!s) return null;
    const m = s.replace(/,/g, '').match(/(?:[$£€]|US \$|C \$|AU \$|EUR)\s*(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : null;
  }

  function parseCount(s) {
    // "1.2K" -> 1200, "12,345" -> 12345
    if (!s) return null;
    const m = s.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KkMm]?)/);
    if (!m) return null;
    let n = parseFloat(m[1]);
    if (/k/i.test(m[2])) n *= 1000;
    if (/m/i.test(m[2])) n *= 1e6;
    return Math.round(n);
  }

  function parseSellerText(s) {
    // New layout: "techdeals 99.5% positive (1.2K)"
    // Old layout: "techdeals (1,234) 99.5%"
    const out = { name: null, pct: null, count: null };
    if (!s) return out;
    let m = s.match(/^(.*?)\s*([\d.]+)%\s*positive\s*\(([\d.,]+\s*[KkMm]?)\)/);
    if (m) return { name: m[1].trim() || null, pct: parseFloat(m[2]), count: parseCount(m[3]) };
    m = s.match(/^(.*?)\s*\(([\d.,]+\s*[KkMm]?)\)\s*([\d.]+)%/);
    if (m) return { name: m[1].trim() || null, pct: parseFloat(m[3]), count: parseCount(m[2]) };
    m = s.match(/([\d.]+)%\s*positive/);
    if (m) out.pct = parseFloat(m[1]);
    return out;
  }

  function parseShipping(rowsText) {
    if (/free (delivery|shipping)/i.test(rowsText)) return 0;
    const m = rowsText.replace(/,/g, '').match(/\+?\s*(?:[$£€]|US \$|C \$|AU \$)\s*(\d+(?:\.\d+)?)\s*(?:delivery|shipping|postage)/i);
    return m ? parseFloat(m[1]) : null;
  }

  function parseLocation(rowsText) {
    const m = rowsText.match(/(?:Located in|from)\s+([A-Z][A-Za-z .'-]+?)(?=\s*(?:$|[|·•]|\d|Free|Sponsored|Buy|or Best|\+))/);
    return m ? m[1].trim() : null;
  }

  // Returns a plain object describing one search result card, or null if it isn't a real listing.
  function parseCard(card) {
    const link = card.querySelector('a[href*="/itm/"]');
    if (!link) return null;
    const idMatch = link.href.match(/\/itm\/(?:[^/?]+\/)?(\d{8,})/);
    if (!idMatch) return null;

    const isNew = card.classList.contains('s-card');
    let title, condition, priceText, rows, sellerText;

    if (isNew) {
      const titleEl = card.querySelector('.s-card__title');
      if (titleEl) {
        const clone = titleEl.cloneNode(true);
        clone.querySelectorAll('.clipped, .s-card__new-listing').forEach((n) => n.remove());
        title = text(clone);
      }
      condition = text(card.querySelector('.s-card__subtitle')).split(/\s*[·|]\s*/)[0];
      priceText = text(card.querySelector('.s-card__price'));
      rows = [...card.querySelectorAll('.s-card__attribute-row, .s-card__footer--row, .s-card__caption')].map(text);
      const sec = card.querySelector('.su-card-container__attributes__secondary');
      sellerText = text(sec);
    } else {
      title = text(card.querySelector('.s-item__title')).replace(/^New Listing/i, '');
      condition = text(card.querySelector('.SECONDARY_INFO'));
      priceText = text(card.querySelector('.s-item__price'));
      rows = [...card.querySelectorAll('.s-item__detail, .s-item__subtitle, .s-item__shipping, .s-item__location, .s-item__purchaseOptions, .s-item__bids, .s-item__free-returns')].map(text);
      sellerText = text(card.querySelector('.s-item__seller-info-text'));
    }

    const rowsText = rows.join(' | ');
    const allText = text(card);
    const price = parseMoney(priceText);
    const shipping = parseShipping(rowsText);
    const seller = parseSellerText(sellerText);

    return {
      id: idMatch[1],
      title: title || '',
      condition: condition || '',
      price,
      shipping,
      total: price == null ? null : price + (shipping || 0),
      sellerName: seller.name,
      feedbackPct: seller.pct,
      feedbackCount: seller.count,
      location: parseLocation(rowsText),
      isAuction: /\d+\s+bids?\b|Time left|\b\d+[dhm](?:\s+\d+[hms])?\s+left\b/i.test(rowsText),
      isBuyItNow: /Buy It Now/i.test(rowsText),
      bestOffer: /Best Offer/i.test(rowsText),
      freeReturns: /free returns/i.test(rowsText),
      sponsored: /\bSponsored\b/.test(allText) && !/Sponsored/i.test(title || ''),
    };
  }

  // ---------- Screening ----------

  const norm = (s) => (s || '').toLowerCase();

  // Returns a list of reasons this listing should be screened out. Empty list = keep.
  function screen(item, s) {
    const reasons = [];
    const t = norm(item.title);

    const seller = norm(item.sellerName);
    if (seller && s.blockedSellers.some((b) => norm(b) === seller)) reasons.push('blocked seller');

    if (item.feedbackPct != null && item.feedbackPct < s.minFeedbackPct) reasons.push(`feedback ${item.feedbackPct}%`);
    if (item.feedbackCount != null && item.feedbackCount < s.minFeedbackCount) reasons.push(`only ${item.feedbackCount} ratings`);
    if (s.hideUnknownSeller && item.feedbackPct == null && item.feedbackCount == null) reasons.push('no seller info');

    const kw = s.blockedKeywords.find((k) => k && t.includes(norm(k)));
    if (kw) reasons.push(`"${kw}"`);
    const missing = s.requiredKeywords.filter((k) => k && !t.includes(norm(k)));
    if (missing.length) reasons.push(`missing "${missing.join('", "')}"`);

    if (item.condition && s.hideConditions.some((c) => norm(item.condition).includes(norm(c)))) reasons.push(item.condition);

    if (item.location && s.blockedCountries.some((c) => norm(item.location).includes(norm(c)))) reasons.push(`from ${item.location}`);

    if (s.maxTotalPrice > 0 && item.total != null && item.total > s.maxTotalPrice) reasons.push(`$${item.total.toFixed(2)} total`);
    if (s.minTotalPrice > 0 && item.total != null && item.total < s.minTotalPrice) reasons.push(`$${item.total.toFixed(2)} total`);

    if (s.hideAuctions && item.isAuction) reasons.push('auction');
    if (s.hideBuyItNow && item.isBuyItNow) reasons.push('Buy It Now');
    if (s.hideSponsored && item.sponsored) reasons.push('sponsored');
    if (s.requireFreeReturns && !item.freeReturns) reasons.push('no free returns');

    return reasons;
  }

  function median(nums) {
    const a = nums.filter((n) => n != null).sort((x, y) => x - y);
    if (!a.length) return null;
    const mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }

  // Exposed for tests (Node). In a userscript manager `module` is undefined and this is skipped.
  if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') {
    module.exports = { parseCard, parseSellerText, parseMoney, parseShipping, parseLocation, parseCount, screen, median, DEFAULTS };
    return;
  }

  // ---------- UI ----------

  let settings = loadSettings();
  let showHidden = false;

  const css = `
    .ebs-hidden { display: none !important; }
    .ebs-dim { opacity: .35; }
    .ebs-dim:hover { opacity: .8; }
    .ebs-tag { display:inline-block; margin:4px 4px 0 0; padding:1px 6px; border-radius:10px; font:12px/18px system-ui,sans-serif; }
    .ebs-reason { background:#fde2e1; color:#8a1c14; }
    .ebs-info { background:#eef1f4; color:#333; }
    .ebs-deal { background:#dff5e3; color:#13612a; font-weight:600; }
    .ebs-block { cursor:pointer; background:#fff; border:1px solid #ccc; color:#555; }
    .ebs-block:hover { border-color:#c0392b; color:#c0392b; }
    #ebs-fab { position:fixed; right:16px; bottom:16px; z-index:2147483646; background:#191919; color:#fff; border:0; border-radius:20px; padding:8px 14px; font:13px system-ui,sans-serif; cursor:pointer; box-shadow:0 2px 8px rgba(0,0,0,.25); }
    #ebs-panel { position:fixed; right:16px; bottom:60px; z-index:2147483647; width:340px; max-height:75vh; overflow:auto; background:#fff; color:#191919; border:1px solid #ddd; border-radius:10px; padding:14px; font:13px system-ui,sans-serif; box-shadow:0 6px 24px rgba(0,0,0,.2); }
    #ebs-panel h3 { margin:0 0 8px; font-size:15px; }
    #ebs-panel h4 { margin:12px 0 4px; font-size:12px; text-transform:uppercase; color:#707070; }
    #ebs-panel label { display:block; margin:4px 0; }
    #ebs-panel input[type=number] { width:80px; }
    #ebs-panel textarea { width:100%; box-sizing:border-box; height:52px; font:12px monospace; }
    #ebs-panel .row { display:flex; gap:8px; margin-top:12px; }
    #ebs-panel button { padding:5px 10px; border-radius:6px; border:1px solid #bbb; background:#f6f6f6; cursor:pointer; }
    #ebs-panel button.primary { background:#3665f3; border-color:#3665f3; color:#fff; }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const fab = document.createElement('button');
  fab.id = 'ebs-fab';
  document.body.appendChild(fab);
  fab.addEventListener('click', togglePanel);

  function cards() {
    // Any result card (list or grid view) that links to an item, skipping cards nested inside another card.
    return [...document.querySelectorAll('.s-card, .s-item')].filter(
      (el) => el.querySelector('a[href*="/itm/"]') && !el.parentElement.closest('.s-card, .s-item')
    );
  }

  function clearMarks(card) {
    card.classList.remove('ebs-hidden', 'ebs-dim');
    card.querySelectorAll('.ebs-tags').forEach((n) => n.remove());
  }

  function addTags(card, tags) {
    const box = document.createElement('div');
    box.className = 'ebs-tags';
    for (const [cls, label, onClick, title] of tags) {
      const span = document.createElement('span');
      span.className = `ebs-tag ${cls}`;
      span.textContent = label;
      if (title) span.title = title;
      if (onClick) span.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(); });
      box.appendChild(span);
    }
    const anchor = card.querySelector('.su-card-container__content, .s-item__info') || card;
    anchor.appendChild(box);
  }

  function blockSeller(name) {
    if (!name || settings.blockedSellers.some((b) => norm(b) === norm(name))) return;
    settings.blockedSellers.push(name);
    saveSettings(settings);
    run();
    if (document.getElementById('ebs-panel')) { closePanel(); togglePanel(); }
  }

  function run() {
    try {
      runInner();
    } catch (e) {
      console.error('[eBay Screener]', e);
      fab.textContent = 'Screener error: ' + e.message;
      fab.style.background = '#c0392b';
    }
  }

  function runInner() {
    let hidden = 0;
    let total = 0;
    const kept = [];
    for (const card of cards()) {
      clearMarks(card);
      const item = parseCard(card);
      if (!item) continue;
      total++;
      if (!settings.enabled) continue;
      const reasons = screen(item, settings);
      const tags = [];
      if (reasons.length) {
        hidden++;
        if (settings.mode === 'hide' && !showHidden) card.classList.add('ebs-hidden');
        else card.classList.add('ebs-dim');
        reasons.forEach((r) => tags.push(['ebs-reason', r]));
      } else {
        kept.push({ card, item });
      }
      if (item.total != null && item.shipping) tags.push(['ebs-info', `$${item.total.toFixed(2)} with shipping`]);
      if (item.sellerName) tags.push(['ebs-block', `block ${item.sellerName}`, () => blockSeller(item.sellerName), 'Hide every listing from this seller']);
      if (!reasons.length || settings.mode === 'dim' || showHidden) card._ebsTags = tags; else card._ebsTags = null;
    }

    const med = settings.markDeals ? median(kept.map((k) => k.item.total)) : null;
    for (const { card, item } of kept) {
      if (med && item.total != null && item.total <= med * 0.8 && kept.length >= 5) {
        card._ebsTags.unshift(['ebs-deal', `${Math.round((1 - item.total / med) * 100)}% under median`, null, `Median of the ${kept.length} listings left on this page: $${med.toFixed(2)}`]);
      }
    }
    for (const card of cards()) if (card._ebsTags && card._ebsTags.length) addTags(card, card._ebsTags);

    if (!settings.enabled) fab.textContent = 'Screener: off';
    else if (!total) fab.textContent = 'Screener: no results on this page';
    else fab.textContent = `Screener: ${hidden}/${total} hidden`;
  }

  // ---------- Settings panel ----------

  function closePanel() {
    const p = document.getElementById('ebs-panel');
    if (p) p.remove();
  }

  function togglePanel() {
    if (document.getElementById('ebs-panel')) return closePanel();
    const s = settings;
    const p = document.createElement('div');
    p.id = 'ebs-panel';
    const list = (a) => (a || []).join('\n');
    const chk = (k, label) => `<label><input type="checkbox" data-k="${k}" ${s[k] ? 'checked' : ''}> ${label}</label>`;
    const num = (k, label, step) => `<label>${label} <input type="number" step="${step || 1}" data-k="${k}" value="${s[k]}"></label>`;
    const area = (k, label) => `<h4>${label}</h4><textarea data-k="${k}" data-list="1">${list(s[k]).replace(/</g, '&lt;')}</textarea>`;
    p.innerHTML = `
      <h3>eBay Screener</h3>
      ${chk('enabled', 'Screening on')}
      <label>Screened listings: <select data-k="mode">
        <option value="hide" ${s.mode === 'hide' ? 'selected' : ''}>hide</option>
        <option value="dim" ${s.mode === 'dim' ? 'selected' : ''}>dim and show why</option>
      </select></label>
      <label><input type="checkbox" id="ebs-show" ${showHidden ? 'checked' : ''}> Show hidden listings for now</label>
      <h4>Seller</h4>
      ${num('minFeedbackPct', 'Min positive feedback %', 0.1)}
      ${num('minFeedbackCount', 'Min number of ratings')}
      ${chk('hideUnknownSeller', 'Hide if seller info is missing')}
      ${area('blockedSellers', 'Blocked sellers (one per line)')}
      ${area('blockedCountries', 'Hide items located in (one per line)')}
      <h4>Listing</h4>
      ${num('minTotalPrice', 'Min total price, 0 = none', 0.01)}
      ${num('maxTotalPrice', 'Max total price, 0 = none', 0.01)}
      ${chk('hideAuctions', 'Hide auctions')}
      ${chk('hideBuyItNow', 'Hide Buy It Now')}
      ${chk('hideSponsored', 'Hide sponsored')}
      ${chk('requireFreeReturns', 'Only free returns')}
      ${chk('markDeals', 'Tag listings 20%+ under the page median')}
      ${area('blockedKeywords', 'Hide titles containing (one per line)')}
      ${area('requiredKeywords', 'Titles must contain all of (one per line)')}
      ${area('hideConditions', 'Hide conditions (one per line)')}
      <div class="row">
        <button class="primary" id="ebs-save">Save</button>
        <button id="ebs-export">Copy settings</button>
        <button id="ebs-import">Paste settings</button>
        <button id="ebs-close">Close</button>
      </div>`;
    document.body.appendChild(p);

    p.querySelector('#ebs-show').addEventListener('change', (e) => { showHidden = e.target.checked; run(); });
    p.querySelector('#ebs-close').addEventListener('click', closePanel);
    p.querySelector('#ebs-save').addEventListener('click', () => {
      const next = Object.assign({}, settings);
      p.querySelectorAll('[data-k]').forEach((el) => {
        const k = el.dataset.k;
        if (el.type === 'checkbox') next[k] = el.checked;
        else if (el.type === 'number') next[k] = parseFloat(el.value) || 0;
        else if (el.dataset.list) next[k] = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
        else next[k] = el.value;
      });
      settings = next;
      saveSettings(settings);
      run();
      closePanel();
    });
    p.querySelector('#ebs-export').addEventListener('click', async () => {
      await navigator.clipboard.writeText(JSON.stringify(settings, null, 2));
      p.querySelector('#ebs-export').textContent = 'Copied';
    });
    p.querySelector('#ebs-import').addEventListener('click', async () => {
      try {
        const parsed = JSON.parse(await navigator.clipboard.readText());
        settings = Object.assign({}, DEFAULTS, parsed);
        saveSettings(settings);
        run();
        closePanel();
        togglePanel();
      } catch (e) {
        p.querySelector('#ebs-import').textContent = 'Clipboard is not valid settings';
      }
    });
  }

  // ---------- Go ----------

  console.info('[eBay Screener] v' + (typeof GM_info !== 'undefined' ? GM_info.script.version : '?') + ' running on', location.href);
  run();
  // eBay loads and swaps results dynamically; rescreen when the list changes.
  let pending = null;
  const results = document.body;
  new MutationObserver((muts) => {
    if (muts.every((m) => [...m.addedNodes].every((n) => n.nodeType !== 1 || n.classList.contains('ebs-tags')))) return;
    clearTimeout(pending);
    pending = setTimeout(run, 300);
  }).observe(results, { childList: true, subtree: true });
})();
