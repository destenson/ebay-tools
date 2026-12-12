# eBay Screener

A userscript that screens eBay search results in your own browser. It runs on ebay.com pages, so it uses your normal eBay login, needs no API keys, and sends nothing anywhere. Your filter settings stay in your userscript manager's storage on your computer.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Edge, Firefox, Safari) or Violentmonkey.
2. In Chrome or Edge, turn on **Allow User Scripts** for Tampermonkey (Extensions > Tampermonkey > Details), or Developer mode on older versions.
3. Open the [install link](https://raw.githubusercontent.com/destenson/ebay-tools/main/screener/ebay-screener.user.js). Tampermonkey shows an install page; click **Install**. Updates arrive automatically after that, because every change bumps `@version`.
4. Search on eBay. A **Screener** button appears at the bottom right.

## What it screens

- **Seller:** minimum positive feedback %, minimum number of ratings, blocked sellers (one click on the "block" tag under a listing), and item locations to hide.
- **Listing:** title keywords to hide (for parts, box only, untested...), keywords that must appear, conditions to hide, min and max total price including shipping, auctions or Buy It Now, sponsored listings, and listings without free returns.
- **Deals:** listings 20% or more under the median total price of what's left on the page get a green tag. This is a rough signal, not a sold-price comparison.

Screened listings are hidden, or dimmed with the reasons shown if you pick that mode. "Copy settings" and "Paste settings" move your filters between browsers.

## Limits

It reads eBay's page markup, so a redesign of eBay's search page can break it until the selectors are updated. It handles both the current `s-card` layout and the older `s-item` layout. The search results page only shows a seller's feedback when eBay includes it; turn on "Hide if seller info is missing" to be strict.

## Tests

```
npm i jsdom
node screener/test/screener.test.js
node screener/test/ui.test.js
```
