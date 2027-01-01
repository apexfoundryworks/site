# Typewriter

Two typewriters in the browser, each with its own sounds: a lever machine and an IBM ball machine. Live at https://apexfoundryworks.com/typewriter/. There is also a Mac app, kept in a separate repository. The two are changed separately.

## Use it

- Type on your keyboard, or tap the keys on screen. Switch machines at the top left.
- A line holds up to 60 letters. The bell rings 7 before the end. Press Return to go on.
- **Back** on the lever machine only backs up, so you type over mistakes. On the ball machine, **Correct** (or your Delete key) lifts the letter off.
- **Pull out page** shows the whole sheet, ready to print, save as a PDF or copy as text.
- **New sheet** starts a clean page and keeps the old one in the **Drawer**, where you can print several at once, put one back in its machine or throw pages away.
- **Setup** has the margins, line spacing, sound, volume and motor hum.
- **Time me** gives you a passage to copy and measures speed and accuracy over 1, 2 or 5 minutes. It uses a spare sheet, and your own page comes back afterwards.
- Tab types a tab. To reach the buttons at the top with the keyboard, press Shift-Tab.

Pages, settings and best speeds are saved in the browser's local storage, under names that start with `typewriter.`. Nothing is sent anywhere.

## Files

| File | Job |
| --- | --- |
| `engine.js` | The page, key layout, typing timer, passages, motion and sounds. No user interface |
| `machine.js` | Draws the machines and the page, and makes the PDF |
| `app.js` | Keys, buttons, sound playback and saving |
| `sw.js` | Lets it open with no signal |
| `fonts/` | Special Elite (Apache License) and Courier Prime (Open Font License), with their licenses |

There is nothing to build. **For each release**, change the version in `app.js`, `index.html` (four places), `sw.js` (two places) and the homepage's `data-version`. `tests/engine.mjs` fails if one is missed.

## Test it

```
cd typewriter/tests && npm install && npx playwright install chromium
npm test
```
