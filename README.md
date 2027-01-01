# Apex Foundry Works

**Live site:** https://apexfoundryworks.com

Free game, golf and 3D printing apps that run in the browser.

| App | Open it |
|---|---|
| Mahjong Hand Finder | https://apexfoundryworks.com/mahjong/ |
| BoltForge (bolts, nuts and washers to 3D print) | https://apexfoundryworks.com/boltforge/ |
| Typewriter (a lever machine and an IBM ball machine) | https://apexfoundryworks.com/typewriter/ |
| Golf Stats | https://apexfoundryworks.com/golf/ |
| Enigma (a working Enigma machine) | https://apexfoundryworks.com/enigma/ |
| Bombe (breaks Enigma messages, step by step) | https://apexfoundryworks.com/bombe/ |

The site also has a [blog](https://apexfoundryworks.com/blog/), [FAQ](https://apexfoundryworks.com/faq/), [About page](https://apexfoundryworks.com/about/) and [contact form](https://apexfoundryworks.com/contact/).

## For anyone changing this repo

Merging to `main` publishes the site. Everything here is public, including the `.md` files, so never commit an unlocked card file, card photos or private notes. Don't delete `CNAME`; it holds the site's domain.

## Enigma and Bombe

Plain JavaScript modules with no build step. `bombe/` uses `engine.js`, `ui.js`, `words.js`, `base.css` and the fonts from `enigma/`. `node enigma/tests/test.mjs` checks the cipher and the code breaker against the Mac apps' results. When you release a change, raise `data-version` in the home page's app folder.

## License

Copyright (c) 2026 Kurt Crockett (Apex Foundry Works). All rights reserved. The code is public so the site can be hosted, but it is not open source. The fonts in `enigma/fonts` (SIL Open Font License) and the word lists in `enigma/words-*.txt` (CC BY-SA 4.0) have their own licenses beside them. See [LICENSE](LICENSE) and the [Terms](https://apexfoundryworks.com/terms/).
