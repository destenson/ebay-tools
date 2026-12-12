// Loads the userscript into a fake eBay page and checks it hides and tags listings.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const src = fs.readFileSync(path.join(__dirname, '..', 'ebay-screener.user.js'), 'utf8');
const card = (id, title, fb) => `<li class="s-card"><div class="su-card-container__content"><a href="https://www.ebay.com/itm/${id}"><div class="s-card__title">${title}</div></a>
  <div class="s-card__subtitle">Pre-Owned</div><span class="s-card__price">$100.00</span>
  <div class="su-card-container__attributes__secondary"><div class="s-card__attribute-row"><span>seller${id} </span><span>${fb}</span></div></div></div></li>`;
const dom = new JSDOM(`<body><ul class="srp-results">${card('111111111', 'Good laptop', '99.9% positive (5K)')}${card('222222222', 'Laptop for parts', '99.9% positive (5K)')}${card('333333333', 'Laptop', '90% positive (5K)')}</ul></body>`,
  { url: 'https://www.ebay.com/sch/i.html', runScripts: 'outside-only' });
dom.window.eval(src);
const doc = dom.window.document;
const hidden = [...doc.querySelectorAll('li.ebs-hidden')].length;
assert.strictEqual(hidden, 2);
assert.match(doc.getElementById('ebs-fab').textContent, /2\/3 hidden/);
assert(doc.querySelector('.ebs-block'), 'block-seller tag present');
doc.getElementById('ebs-fab').click();
assert(doc.getElementById('ebs-panel'), 'panel opens');
doc.querySelector('[data-k="mode"]').value = 'dim';
doc.getElementById('ebs-save').click();
assert.strictEqual(doc.querySelectorAll('li.ebs-dim').length, 2);
assert.strictEqual(doc.querySelectorAll('.ebs-reason').length, 2);
doc.querySelector('li .ebs-block').click();
assert.match(doc.getElementById('ebs-fab').textContent, /3\/3 hidden/);
console.log('ui test passed');

// The button also appears on pages with no results, so it's clear the script is running.
const home = new JSDOM('<body><div>eBay home</div></body>', { url: 'https://www.ebay.com/', runScripts: 'outside-only' });
home.window.eval(src);
assert.match(home.window.document.getElementById('ebs-fab').textContent, /no results on this page/);
console.log('homepage test passed');
