# Apex Foundry Works

**Live site:** https://apexfoundryworks.com

Free game, golf and 3D printing apps that run in the browser.

| App | Open it |
|---|---|
| Mahjong Hand Finder | https://apexfoundryworks.com/mahjong/ |
| BoltForge (bolts, nuts and washers to 3D print) | https://apexfoundryworks.com/boltforge/ |
| Typewriter (a lever machine and an IBM ball machine) | https://apexfoundryworks.com/typewriter/ |
| Punch Card (write programs on punch cards and run them) | https://apexfoundryworks.com/punchcard/ |
| Golf Stats | https://apexfoundryworks.com/golf/ |
| Golf Trip Planner | https://apexfoundryworks.com/golf-trip/ |
| Enigma (a working Enigma machine) | https://apexfoundryworks.com/enigma/ |
| Bombe (breaks Enigma messages, step by step) | https://apexfoundryworks.com/bombe/ |

The site also has a [blog](https://apexfoundryworks.com/blog/), [FAQ](https://apexfoundryworks.com/faq/), [About page](https://apexfoundryworks.com/about/) and [contact form](https://apexfoundryworks.com/contact/).

## For anyone changing this repo

Merging to `main` publishes the site. Everything here is public, including the `.md` files, so never commit an unlocked card file, card photos or private notes. Don't delete `CNAME`; it holds the site's domain.

## Enigma and Bombe

Plain JavaScript modules with no build step. `bombe/` uses `engine.js`, `ui.js`, `words.js`, `base.css` and the fonts from `enigma/`. `node enigma/tests/test.mjs` checks the cipher and the code breaker against the Mac apps' results. When you release a change, raise `data-version` in the home page's app folder.

## Punch Card

`punchcard/` is the web version of a Mac app kept in a private repository. Its `.js` files, `style.css` and `punchcard.wasm` are copied from `punchcard/Web/page` there, after `sh Web/build.sh`, and aren't edited here. Only `index.html`, `site.js`, `sw.js`, the manifest, the icons and `tests/` belong to this site. When you release a change, raise `data-version` in the home page's app folder.

## Golf Trip Planner

The design, with pictures, is in [golf-trip/README.md](golf-trip/README.md).

`golf-trip/` is plain JavaScript with no build step. `lists.js` reads course lists, `app.js` is the page, and `sample.js` makes the made-up courses a visitor sees first. Votes are never stored in this repository: they stay on the golfer's device, or in the trip owner's Google Sheet through `sheet-script.js`, which the owner pastes into Apps Script. Don't commit a golfer's link, because anyone with one can vote as that golfer. `golf-trip/tests/smoke.mjs` checks the main steps. When you release a change, raise `data-version` in the home page's app folder.

## License

Copyright (c) 2026 Kurt Crockett (Apex Foundry Works). All rights reserved. The code is public so the site can be hosted, but it is not open source. The fonts in `enigma/fonts` (SIL Open Font License) and the word lists in `enigma/words-*.txt` (CC BY-SA 4.0) have their own licenses beside them. Preact (MIT) and htm (Apache 2.0) in `punchcard/vendor` have their own too. See [LICENSE](LICENSE) and the [Terms](https://apexfoundryworks.com/terms/).
