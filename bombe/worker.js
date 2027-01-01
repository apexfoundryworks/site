// Runs the code breaker away from the page, one rotor order or one setting at a time.
import { Crib, ORDERS, Scrambler, quick, runAndCheck, scan, solve } from './solver.js';

// The wiring of the last few rotor orders. All 60 would take 27 MB in every worker.
const cache = new Map();
function scrambler(order, reflector) {
  const key = reflector + order;
  let s = cache.get(key);
  if (s) cache.delete(key); else s = new Scrambler(ORDERS[order], reflector);
  cache.set(key, s);
  if (cache.size > 16) cache.delete(cache.keys().next().value);
  return s;
}
const jobs = {
  run: ({ order, reflector, cipher, word, place, turnover }) => runAndCheck(scrambler(order, reflector), new Crib(cipher, word, place), turnover),
  /** Every position of one rotor order with no guess, and the 300 best after a quick look for cables. */
  hunt({ order, reflector, cipher }) {
    const s = scrambler(order, reflector);
    return scan(s, cipher).map(c => ({ ...c, order, bunched: quick(c, s, cipher) })).sort((a, b) => b.bunched - a.bunched).slice(0, 300);
  },
  solve: ({ candidate, reflector, cipher }) => solve(candidate, scrambler(candidate.order, reflector), cipher),
};
onmessage = ({ data: { id, kind, job } }) => {
  try { postMessage({ id, result: jobs[kind](job) }); } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
