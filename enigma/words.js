// Turns run-together Enigma text, such as GOODMORNINGXWEATHERREPORT, back into words: "Good
// morning weather report". Operators had no space bar, so they typed X between words, spelled
// out umlauts (UE for Ü) and often wrote Q for CH.

import { text } from './engine.js';

/** German verb prefixes that are written apart from the verb only in some sentences. */
const PREFIXES = new Set('ab an auf aus ein mit nach vor zu zurück weg los durch um unter über her hin heraus fest vorbei'.split(' '));
/** Sea areas in German naval messages that are missing from the word lists. */
const PLACES = ' Biskaya:50 Skagerrak:50 Kattegat:50 Ärmelkanal:52 Färöer:52 Shetland:52 Orkney:52 Hebriden:52';
const SPELL = { Ä: 'AE', Ö: 'OE', Ü: 'UE', ẞ: 'SS' };
const capital = w => w[0] !== w[0].toLowerCase();

export class Lexicon {
  constructor(list, german) {
    this.german = german;
    this.longest = 0;
    /** Spelling as Enigma letters → [the word as written, its cost: minus log10 of how often it is used]. */
    this.words = new Map();
    for (const entry of (german ? list.trim() + PLACES : list.trim()).split(' ')) {
      const colon = entry.lastIndexOf(':'), n = +entry.slice(colon + 1) / 10, word = entry.slice(0, colon);
      const key = word.toUpperCase().replace(/[ÄÖÜẞ]/g, c => SPELL[c]);
      // A name with a capital is a poor guess for a few letters that make no other word.
      this.add(key, word, n + (!german && word !== 'I' && capital(word) ? 1.2 : 0));
      if (german && key.includes('CH')) this.add(key.replaceAll('CH', 'Q'), word, n + 0.3);
    }
  }
  add(key, word, cost) {
    if (!/^[A-Z]+$/.test(key)) return;
    const old = this.words.get(key);
    if (old && old[1] <= cost) return;
    this.words.set(key, [word, cost]);
    this.longest = Math.max(this.longest, key.length);
  }

  /** The cheapest way to cut the text into words, X separators and, where nothing fits, single letters. */
  split(t) {
    const n = t.length, german = this.german;
    if (!n) return { text: '', cost: 0 };
    // If X often stands for a space, two words with no X between them are unlikely.
    const usesX = (t.match(/X/g) || []).length * 14 > n;
    const together = usesX ? 2.5 : 0.4, perWord = 0.6, stray = 4.2;
    // German writes compounds as one word, often with an S between the parts, as in
    // Versorgungsschiffe. So where X marks the spaces, two German nouns with no X between them
    // are joined, unless the result would be too long to be likely.
    const compound = 1.2, link = 0.6, longestCompound = 20;
    // best[i] is the cheapest reading of the first i letters. Each says how it ends: in a word,
    // in a German noun, in a linking S or in a verb prefix, and how long that word is so far.
    const best = Array(n + 1).fill(null);
    best[0] = { cost: 0, run: 0 };
    for (let i = 0; i < n; i++) {
      const b = best[i];
      if (!b) continue;
      const offer = (j, cost, kind, more) => { if (!best[j] || cost < best[j].cost) best[j] = { cost, kind, from: i, run: 0, ...more }; };
      if (t[i] === 'X') offer(i + 1, b.cost, 'x');
      if (german && usesX && b.noun && !b.linked && t[i] === 'S') {
        offer(i + 1, b.cost + link, 'link', { inWord: true, noun: true, run: b.run + 1, linked: true });
      }
      offer(i + 1, b.cost + stray, 'letter');
      for (let j = i + 1; j <= Math.min(n, i + this.longest); j++) {
        const found = this.words.get(t.slice(i, j));
        if (!found) continue;
        const [word, cost] = found, noun = german && capital(word);
        const joined = german && usesX && b.run + j - i <= longestCompound && !!(b.noun && noun || b.prefix && !noun && j - i >= 5);
        if (b.linked && !joined) continue;
        offer(j, b.cost + cost + perWord + (b.inWord ? (joined ? compound : together) : 0), 'word',
          { word, joined, inWord: true, noun, run: (joined ? b.run : 0) + j - i, prefix: german && !joined && PREFIXES.has(word) });
      }
    }
    // Read back to front, then put the pieces in order.
    const parts = [];
    for (let j = n; j > 0; j = best[j].from) parts.push(best[j]);
    const pieces = [];
    let loose = '', glue = false;
    const flush = () => { if (loose) { pieces.push(loose); loose = ''; } };
    for (const p of parts.reverse()) {
      if (p.kind === 'letter') loose += t[p.from];
      else if (p.kind === 'x') { flush(); glue = false; }
      else if (p.kind === 'link') { pieces[pieces.length - 1] += 's'; glue = true; }
      else {
        flush();
        if ((p.joined || glue) && pieces.length) pieces[pieces.length - 1] += p.word.toLowerCase(); else pieces.push(p.word);
        glue = false;
      }
    }
    flush();
    const s = pieces.join(' ');
    return { text: s && s[0].toUpperCase() + s.slice(1), cost: best[n].cost / n };
  }
}

/** The likelier reading of English and German. */
export function readWith(english, german, message) {
  const t = text(message), a = english.split(t), b = german.split(t);
  return a.cost <= b.cost ? { text: a.text, language: 'English' } : { text: b.text, language: 'German' };
}

let lists;
/** Downloads the word lists the first time, then reads the message. */
export async function read(message) {
  lists ||= Promise.all(['en', 'de'].map(async l => {
    const r = await fetch(new URL(`words-${l}.txt`, import.meta.url));
    if (!r.ok) throw new Error(`words-${l}.txt: ${r.status}`);
    return new Lexicon(await r.text(), l === 'de');
  }));
  try { return readWith(...await lists, message); } catch (e) { lists = null; throw e; }
}
