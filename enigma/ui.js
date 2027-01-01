// Small pieces of interface that the Enigma and Bombe pages share.

import { read } from './words.js';

/** Makes an element: el('p', { class: 'note' }, 'text', child, ...). Text is never read as HTML. */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...children.flat().filter(c => c != null && c !== false));
  return e;
}

let note, hide;
/** A short message at the bottom of the screen, also read out by screen readers. */
export function toast(message) {
  note ||= document.body.appendChild(el('div', { class: 'toast', role: 'status' }));
  // A dialog covers everything outside it, so the message goes inside one that is open.
  (document.querySelector('dialog[open]') || document.body).append(note);
  note.textContent = message;
  note.classList.add('on');
  clearTimeout(hide);
  hide = setTimeout(() => note.classList.remove('on'), 3200);
}

export async function copy(s, done = 'Copied') {
  try { await navigator.clipboard.writeText(s); toast(done); } catch { toast('This browser blocked the copy. Select the text and copy it instead.'); }
}

/** Closes a dialog when its backdrop or a button with data-close is clicked. */
export function closable(dialog) {
  dialog.addEventListener('click', e => {
    const r = dialog.getBoundingClientRect();
    const outside = e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside || e.target.closest('[data-close]')) dialog.close();
  });
}

const reads = new WeakMap();
/** Shows Enigma letters as plain words in `box`, with an English translation for German. */
export async function showReading(box, message) {
  const turn = {};
  reads.set(box, turn);
  if (!box.childElementCount) box.replaceChildren(el('p', { class: 'dim' }, 'Reading…'));
  let r;
  try { r = await read(message); } catch { r = null; }
  if (reads.get(box) !== turn) return;   // a newer message came in meanwhile
  if (!r) { box.replaceChildren(el('p', {}, 'The word lists did not load. Check your connection and try again.')); return; }
  box.replaceChildren(el('p', { class: 'reading', lang: r.language === 'German' ? 'de' : 'en' }, r.text));
  if (r.language === 'German') box.append(await translation(r.text));
}

// Some browsers, such as Chrome on a computer, can translate on the device. Elsewhere a link
// opens Google Translate, and says so, because that sends the text to Google.
async function translation(german) {
  const pair = { sourceLanguage: 'de', targetLanguage: 'en' };
  let able = false;
  try { able = 'Translator' in self && await self.Translator.availability(pair) !== 'unavailable'; } catch { /* use the link */ }
  const link = () => el('p', {},
    el('a', { class: 'button', target: '_blank', rel: 'noopener', href: 'https://translate.google.com/?' + new URLSearchParams({ sl: 'de', tl: 'en', op: 'translate', text: german.slice(0, 4500) }) }, 'Translate with Google'),
    el('small', { class: 'dim' }, 'Opens Google Translate and sends it this text.'));
  if (!able) return link();
  const box = el('div');
  const button = el('button', { type: 'button', onclick: async () => {
    button.disabled = true;
    button.textContent = 'Translating…';
    try {
      const t = await self.Translator.create({ ...pair, monitor: m => m.addEventListener('downloadprogress', e => {
        button.textContent = e.loaded < 1 ? `Getting German ready: ${Math.round(e.loaded * 100)}%` : 'Translating…';
      }) });
      const english = await t.translate(german);
      t.destroy?.();
      box.replaceChildren(el('h3', {}, 'In English'), el('p', { class: 'reading' }, english));
    } catch { box.replaceChildren(el('p', {}, 'The translation in this browser did not work.'), link()); }
  } }, 'Translate into English');
  box.append(el('p', {}, button));
  return box;
}
