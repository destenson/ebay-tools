// Run: node test/screener.test.js  (needs jsdom)
const assert = require('assert');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const S = require(path.join(__dirname, '..', 'ebay-screener.user.js'));

function newCard({ id = '123456789012', title, cond = 'Pre-Owned', price = '$100.00', rows = [], seller = 'goodseller', fb = '99.8% positive (12K)' }) {
  return `<li class="s-card" data-listingid="1"><div class="su-card-container"><div class="su-card-container__content">
    <div class="su-card-container__header"><a class="s-card__link" href="https://www.ebay.com/itm/${id}?hash=x">
      <div class="s-card__title"><span class="su-styled-text primary">${title}</span><span class="clipped">Opens in a new window or tab</span></div></a>
      <div class="s-card__subtitle"><span class="su-styled-text secondary">${cond}</span> · <span>Lenovo</span></div></div>
    <div class="su-card-container__attributes">
      <div class="su-card-container__attributes__primary">
        <div class="s-card__attribute-row"><span class="su-styled-text primary bold large-1 s-card__price">${price}</span></div>
        ${rows.map((r) => `<div class="s-card__attribute-row"><span class="su-styled-text secondary large">${r}</span></div>`).join('')}
      </div>
      <div class="su-card-container__attributes__secondary">
        <div class="s-card__attribute-row"><span class="su-styled-text primary large">${seller} </span><span class="su-styled-text primary large">${fb}</span></div>
      </div></div></div></div></li>`;
}
function oldCard({ id = '223456789012', title, price, ship, loc, seller }) {
  return `<li class="s-item"><div class="s-item__info"><a class="s-item__link" href="https://www.ebay.com/itm/${id}">
    <div class="s-item__title"><span>New Listing${title}</span></div></a>
    <div class="s-item__subtitle"><span class="SECONDARY_INFO">Brand New</span></div>
    <span class="s-item__price">${price}</span><span class="s-item__shipping">${ship}</span>
    <span class="s-item__location">${loc}</span>
    <span class="s-item__seller-info-text">${seller}</span></div></li>`;
}

const dom = new JSDOM(`<ul class="srp-results">
  ${newCard({ title: 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB', rows: ['Buy It Now', '+$12.50 delivery', 'Located in United States', 'Free returns'] })}
  ${newCard({ id: '123456789013', title: 'ThinkPad X1 Carbon FOR PARTS no power', cond: 'For parts or not working', price: '$80.00', rows: ['5 bids · 1d 3h left', 'Free delivery', 'Located in China'], seller: 'cheapo', fb: '94.1% positive (37)' })}
  ${newCard({ id: '123456789014', title: 'X1 Carbon Gen 10', price: '$350.00 to $420.00', rows: ['Buy It Now', 'or Best Offer', 'Free delivery'], seller: 'mid', fb: '100% positive (1.5K)' })}
  ${oldCard({ title: 'ThinkPad X1 Yoga', price: '$1,050.99', ship: '+$20.00 shipping', loc: 'from Hong Kong', seller: 'oldseller (1,234) 99.2%' })}
  <li class="s-card"><a href="https://www.ebay.com/sch/foo">Shop on eBay</a></li>
</ul>`, { url: 'https://www.ebay.com/sch/i.html' });
const cards = [...dom.window.document.querySelectorAll('li')];
const items = cards.map(S.parseCard);

// parsing
assert.strictEqual(items[4], null, 'placeholder card ignored');
const [a, b, c, d] = items;
assert.strictEqual(a.id, '123456789012');
assert.strictEqual(a.title, 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB');
assert.strictEqual(a.condition, 'Pre-Owned');
assert.strictEqual(a.price, 100);
assert.strictEqual(a.shipping, 12.5);
assert.strictEqual(a.total, 112.5);
assert.strictEqual(a.sellerName, 'goodseller');
assert.strictEqual(a.feedbackPct, 99.8);
assert.strictEqual(a.feedbackCount, 12000);
assert.strictEqual(a.location, 'United States');
assert.strictEqual(a.freeReturns, true);
assert.strictEqual(a.isAuction, false);
assert.strictEqual(a.isBuyItNow, true);

assert.strictEqual(b.isAuction, true);
assert.strictEqual(b.shipping, 0);
assert.strictEqual(b.location, 'China');
assert.strictEqual(b.feedbackCount, 37);
assert.strictEqual(b.condition, 'For parts or not working');

assert.strictEqual(c.price, 350, 'price range takes the low end');
assert.strictEqual(c.bestOffer, true);
assert.strictEqual(c.feedbackPct, 100);

assert.strictEqual(d.title, 'ThinkPad X1 Yoga');
assert.strictEqual(d.price, 1050.99);
assert.strictEqual(d.total, 1070.99);
assert.strictEqual(d.location, 'Hong Kong');
assert.deepStrictEqual([d.sellerName, d.feedbackCount, d.feedbackPct], ['oldseller', 1234, 99.2]);

// screening
const s = Object.assign({}, S.DEFAULTS);
assert.deepStrictEqual(S.screen(a, s), []);
const rb = S.screen(b, s);
assert(rb.includes('feedback 94.1%'), rb);
assert(rb.includes('only 37 ratings'), rb);
assert(rb.some((r) => r.startsWith('"')), 'keyword hit: ' + rb);
assert(rb.includes('For parts or not working'), rb);
assert.deepStrictEqual(S.screen(c, s), []);
assert.deepStrictEqual(S.screen(d, Object.assign({}, s, { blockedCountries: ['hong kong'] })), ['from Hong Kong']);
assert.deepStrictEqual(S.screen(a, Object.assign({}, s, { blockedSellers: ['GoodSeller'] })), ['blocked seller']);
assert.deepStrictEqual(S.screen(a, Object.assign({}, s, { maxTotalPrice: 110 })), ['$112.50 total']);
assert.deepStrictEqual(S.screen(a, Object.assign({}, s, { requiredKeywords: ['gen 9', '32gb'] })), ['missing "32gb"']);
assert.deepStrictEqual(S.screen(b, Object.assign({}, s, { hideAuctions: true })).includes('auction'), true);
assert.deepStrictEqual(S.screen(c, Object.assign({}, s, { requireFreeReturns: true })), ['no free returns']);
assert.strictEqual(S.median([3, 1, 2, null]), 2);

console.log('all screener tests passed');
