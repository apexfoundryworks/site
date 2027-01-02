/* Apex Foundry Works · Golf Stats
   © 2026 Kurt Crockett (Apex Foundry Works). All rights reserved; see LICENSE.
   One plain script, no build step and no libraries. Data lives in this
   browser's localStorage under one key; Export/Import moves it between devices.

   Data model (saved as JSON):
     courses: [{ id, name, tees, rating, slope, holes: [{ par, yards, hcp }], updated, src? }]
              (src: { id, tee } when the course was picked from the shared course list, courses.json;
               og: the OpenGolfAPI id when it was filled in from the online search)
     rounds:  [{ id, courseId, course: { name, tees, rating, slope, size }, date,
                 holes: [{ n, par, yards, hcp, strokes, putts, fw, pen, sand, done, ps, tee, appr, shots }],
                 players: [{ name, hcp }], hcp, games: { skins, skinAmt, nassau, nassauAmt, strokes },
                 cur, finished, sample, updated }]
   A round on two nines has courseId "<first nine's id>+<second nine's id>".
   players are the (up to 3) other people in the group; h.ps holds their scores in the same order.
   fw is 'hit' | 'left' | 'right' | 'short' | null (null = not recorded, and always null on par 3s).
   Green in regulation is never stored: it is worked out as strokes - putts <= par - 2. */
(function () {
  'use strict';

  const KEY = 'clsGolf.v1';
  const VERSION = '1.41';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const pct = (a, b) => b ? Math.round(100 * a / b) : null;
  const sgn = n => n === 0 ? 'E' : (n > 0 ? '+' + n : String(n));
  const sgn1 = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);
  const fmtDate = s => { try { return new Date(s + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return s; } };
  const TEES = ['Black', 'Blue', 'Gold', 'Copper', 'White', 'Red', 'Silver', 'Bronze', 'Green'];
  const STD_PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
  const STD_HCP = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10];

  /* ---------- Storage ---------- */
  let db = load();
  function blank() { return { v: 1, courses: [], rounds: [], active: null, lastBackup: null }; }
  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.rounds)) return Object.assign(blank(), d); } catch (e) {}
    return blank();
  }
  let persistAsked = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast('Could not save on this device (storage full or private mode).'); }
    if (!persistAsked && navigator.storage && navigator.storage.persist) { persistAsked = true; navigator.storage.persist().catch(() => {}); }
    if (sync && !sync.applying) sync.schedule();                  // sync a few seconds after the last change
  }
  const course = id => db.courses.find(c => c.id === id);
  const round = id => db.rounds.find(r => r.id === id);
  // Two nines played as one round: courseId is "first+second". These find the course behind a round or a hole.
  const courseIdsOf = r => String(r.courseId || '').split('+');
  const playedOn = (r, id) => courseIdsOf(r).includes(id);
  function holeCourse(r, h) {
    const ids = courseIdsOf(r), two = ids.length === 2, c = course(ids[two && h.n > 9 ? 1 : 0]);
    return { c, i: two ? (h.n - 1) % 9 : h.n - 1, two };
  }
  const activeRound = () => { const r = round(db.active); return r && !r.finished ? r : null; };

  /* ---------- Golf math ---------- */
  const girOf = h => h.strokes - h.putts <= h.par - 2;
  function holeName(d) {
    return d <= -3 ? 'Albatross' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : d === 3 ? 'Triple bogey' : '+' + d;
  }
  function svClass(d) { return d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? '' : d === 1 ? 'bogey' : 'dbl'; }

  // All the per-round numbers, from the holes that have been entered.
  function stats(holes) {
    const s = { n: 0, strokes: 0, par: 0, putts: 0, fwHit: 0, fwN: 0, fwL: 0, fwR: 0, fwS: 0, gir: 0, puttsGir: 0,
      scrN: 0, scrY: 0, sandN: 0, sandY: 0, pen: 0, three: 0, one: 0,
      dist: { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 }, byPar: { 3: [0, 0], 4: [0, 0], 5: [0, 0] } };
    holes.forEach(h => {
      if (!h.done) return;
      const d = h.strokes - h.par, g = girOf(h);
      s.n++; s.strokes += h.strokes; s.par += h.par; s.putts += h.putts; s.pen += h.pen || 0;
      if (h.putts >= 3) s.three++;
      if (h.putts === 1) s.one++;
      if (h.par >= 4 && h.fw) { s.fwN++; if (h.fw === 'hit') s.fwHit++; else if (h.fw === 'left') s.fwL++; else if (h.fw === 'right') s.fwR++; else s.fwS++; }
      if (g) { s.gir++; s.puttsGir += h.putts; } else { s.scrN++; if (d <= 0) s.scrY++; }
      if (h.sand) { s.sandN++; if (d <= 0) s.sandY++; }
      s.dist[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'dbl']++;
      const bp = s.byPar[Math.min(5, Math.max(3, h.par))]; bp[0]++; bp[1] += d;
    });
    s.toPar = s.strokes - s.par;
    return s;
  }
  // Handicap strokes per hole for n strokes over these holes: one each on the hardest holes first (lowest hole
  // handicap), then a second time around. A plus player (n < 0) gives strokes back, starting on the easiest hole.
  // null when a hole has no handicap number, because then nobody knows where the strokes go.
  function allot(holes, n) {
    if (!holes.length || holes.some(h => !h.hcp)) return n ? null : holes.map(() => 0);
    const N = holes.length, full = Math.floor(Math.abs(n) / N), rest = Math.abs(n) % N;
    const order = holes.map((_, i) => i).sort((a, b) => holes[a].hcp - holes[b].hcp || a - b);
    if (n < 0) order.reverse();
    const out = Array(N).fill(0);
    order.forEach((i, rank) => { const k = full + (rank < rest ? 1 : 0); out[i] = n < 0 && k ? -k : k; });
    return out;
  }
  const round1 = v => Math.round(v * 10 + 1e-9) / 10;
  // Course rating for the holes played. A course of 18 only has its 18-hole rating, so one nine of it uses half.
  function ratingFor(r) {
    const c = r.course;
    return r.holes.length === 9 && (c.size === 18 || c.rating >= 50) ? c.rating / 2 : c.rating;
  }
  // Strokes a handicap index gets on the holes of this round (the World Handicap System course handicap).
  function courseHandicap(index, r) {
    const par = r.holes.reduce((a, h) => a + h.par, 0), idx = r.holes.length === 9 ? round1(index / 2) : index;
    return Math.round(idx * r.course.slope / 113 + (ratingFor(r) - par));
  }
  // The score that counts for the handicap: each hole stops at net double bogey (par + 2 + the strokes you get there),
  // or at par + 5 until there is an index. Without hole handicaps every hole gets the rounded-up share of strokes.
  function adjustedScore(r, index) {
    const ch = index == null ? 0 : courseHandicap(index, r);
    const get = index == null ? null : allot(r.holes, ch) || r.holes.map(() => Math.ceil(ch / r.holes.length));
    return r.holes.reduce((a, h, i) => a + Math.min(h.strokes, h.par + (get ? 2 + get[i] : 5)), 0);
  }
  const rated = r => r.finished && (r.holes.length === 18 || r.holes.length === 9) && r.course.rating > 0 && r.course.slope > 0 && r.holes.every(h => h.done);
  const rawDiff = (r, index) => (adjustedScore(r, index) - ratingFor(r)) * 113 / r.course.slope;
  // What a player with this index is expected to add on the nine holes they didn't play. The official table is not
  // published; this line matches the examples the USGA gives (14.0 → 8.5, 15.0 → 9.0).
  const expectedNine = index => 0.52 * index + 1.2;
  // World Handicap System index from a list of differentials, oldest first: the best 8 of the last 20, fewer with fewer rounds.
  function indexOf(list) {
    const diffs = list.slice(-20), n = diffs.length;
    if (n < 3) return null;
    const table = { 3: [1, -2], 4: [1, -1], 5: [1, 0], 6: [2, -1], 7: [2, 0], 8: [2, 0], 9: [3, 0], 10: [3, 0], 11: [3, 0], 12: [4, 0], 13: [4, 0], 14: [4, 0], 15: [5, 0], 16: [5, 0], 17: [6, 0], 18: [6, 0], 19: [7, 0], 20: [8, 0] };
    const [use, adj] = table[n], best = diffs.sort((a, b) => a - b).slice(0, use);
    return Math.max(-10, Math.min(54, round1(best.reduce((a, b) => a + b, 0) / use + adj)));
  }
  // Goes through the rated rounds in the order they were played, because the hole limit depends on the index at the time.
  // A 9-hole round counts as nine played plus nine expected; before there is an index, two of them make one 18.
  // Sample rounds only count while there are no finished rounds of your own.
  function handicapRun() {
    const sample = !db.rounds.some(r => r.finished && !r.sample);
    const list = [], diff = new Map();
    let wait = null;
    db.rounds.filter(r => !!r.sample === sample && rated(r))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)))
      .forEach(r => {
        const index = indexOf(list), raw = rawDiff(r, index);
        let d;
        if (r.holes.length === 18) d = round1(raw);
        else if (index != null) d = round1(raw + expectedNine(index));
        else if (wait) { d = round1(wait.raw + raw); diff.set(wait.id, d); wait = null; }
        else { wait = { id: r.id, raw }; return; }
        list.push(d); diff.set(r.id, d);
        // A nine still waiting for a partner can use the index as soon as there is one.
        const now = wait && indexOf(list);
        if (now != null && wait) { const w = round1(wait.raw + expectedNine(now)); list.push(w); diff.set(wait.id, w); wait = null; }
      });
    return { list, diff, sample };
  }
  // Score differential of one round (null when it isn't finished, isn't rated or is a nine waiting for another).
  function differential(r) {
    if (!rated(r)) return null;
    const run = handicapRun();
    if (run.diff.has(r.id)) return run.diff.get(r.id);
    return r.holes.length === 18 ? round1(rawDiff(r, null)) : null;
  }
  // Handicap index estimate: { n: scores used, value, sample: true when it comes from the sample rounds }.
  function handicapIndex() {
    const { list, sample } = handicapRun();
    return { n: Math.min(20, list.length), value: indexOf(list), sample: sample && list.length > 0 };
  }

  /* ---------- Navigation ---------- */
  let view = 'play', viewRound = null;
  // Course scorecards on the Scorecard tab. mode: card, layout, compare or print. hole: the hole open on the layout. open: a course was tapped (phones show the
  // list or the card, not both). tee: the tees picked on the card. pTees and lines: what the blank card prints.
  const cc = { id: null, st: null, area: null, sort: null, holes: '', tee: null, mode: 'card', open: false, q: '', pTees: [], lines: 4, hole: 0 };
  function go(v, opts) {
    view = v;
    if (v !== 'play') gpsStop();
    if (cc.mode === 'print') cc.mode = 'card';
    if (opts && opts.round) viewRound = opts.round;
    $$('.view').forEach(s => s.classList.toggle('on', s.id === v));
    $$('[data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === v ? 'page' : 'false'));
    render();
    window.scrollTo(0, 0);
  }
  /* ---------- 📲 Add to Home Screen (installguide.js) ---------- */
  // Loaded at once so Chrome's install prompt (beforeinstallprompt) is caught. A bar on the start
  // screen on phones and tablets in the browser (Not now = 30 days), ⋯ → Add to Home Screen, and
  // #add-home from the homepage's chooser opens the guide straight away.
  let ah = null;
  const ADDHOME_NOTE = 'Rounds already in Safari? The new icon keeps its own copy. Export them here first (⋯ → Export backup), then Import backup in the app.';
  function addHomeOffer() {
    if (!ah || ah.ahInstalled()) return false;
    if (!ah.ahPlatform().mobile && !ah.ahCanPrompt()) return false;
    if (navigator.webdriver && !window.__addHome) return false;
    let later = 0; try { later = +localStorage.getItem(KEY + '.addHomeLater') || 0; } catch (e) {}
    return Date.now() - later > 30 * 864e5;
  }
  function addHome() { closeSheet(); if (ah) ah.ahAdd({ name: 'Golf Stats', note: ADDHOME_NOTE }).then(() => render()); }
  import('./installguide.js').then(m => {
    ah = m; m.ahOnChange(() => render());
    if (m.ahFromLink()) setTimeout(() => { if (!m.ahInstalled()) addHome(); }, 600);
    render();
  }, () => {});
  // How to allow location again after it was blocked, in the words of this device and browser.
  function locationHow() {
    const any = 'To turn it on, allow location for this site in your browser settings.';
    if (!ah) return any;
    const p = ah.ahPlatform(), app = ah.ahInstalled(), name = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' }[p.browser];
    if (p.ios) return `To turn it on: Settings → Privacy & Security → Location Services → ${name || (p.browser === 'safari' || app ? 'Safari Websites' : 'the app you opened this in')}.`;
    if (p.android) return p.browser === 'chrome' && !app ? 'To turn it on: in Chrome tap ⋮ → Site controls, then allow Location.' : any;
    const mac = 'System Settings → Privacy & Security → Location Services';
    if (p.mac && app) return `To turn it on: ${mac}.`;
    if (p.mac && p.browser === 'safari') return 'To turn it on: in the Safari menu choose Settings → Websites → Location, and allow this site.';
    if (name) return `To turn it on: click the icon just left of the web address, then allow Location.${p.mac ? ` Still off? Turn on ${name} in ${mac}.` : ''}`;
    return any;
  }

  function render() {
    if (view === 'play') renderPlay();
    else if (view === 'summary') renderSummary();
    else if (view === 'stats') renderStats();
    else if (view === 'rounds') renderRounds();
    else if (view === 'courses') renderCourses();
    else if (view === 'admin') renderAdmin();
  }

  /* ---------- Play ---------- */
  let step = 1;
  function holeSoFar(h) {
    const parts = [`${h.strokes} stroke${h.strokes === 1 ? '' : 's'}`];
    if (h.par >= 4) parts.push(h.fw ? (h.fw === 'hit' ? 'Fairway hit' : 'Missed ' + h.fw) : 'Fairway not set');
    const g = girOf(h);
    const clubs = [h.tee && h.tee + ' off the tee', h.par >= 4 && h.appr && h.appr + ' in', (h.shots || []).length && h.shots.map(x => x.yds + ' yds').join(', ')].filter(Boolean);
    return `<p>${parts.join(' · ')}</p><p>GIR ${g ? 'hit' : 'missed'} · ${h.putts} putt${h.putts === 1 ? '' : 's'}${h.pen ? ' · ' + h.pen + ' penalt' + (h.pen === 1 ? 'y' : 'ies') : ''}${h.sand ? ' · bunker' : ''}</p>${clubs.length ? `<p>${clubs.join(' · ')}</p>` : ''}`;
  }
  function renderPlay() {
    const el = $('#play');
    const r = activeRound();
    if (!r) { gpsStop(); el.innerHTML = startScreen(); return; }
    const prevClubs = clubScroll(el);
    const h = r.holes[r.cur];
    const st = stats(r.holes);
    const last = r.cur === r.holes.length - 1;
    const maxPutts = Math.max(0, h.strokes - 1);
    const nextLabel = last ? 'Finish ✓' : '<span class="long">Next hole</span><span class="short">Next</span> →';
    const phoneBack = step === 2 ? 'step1' : r.cur > 0 ? 'prev' : '';
    el.dataset.step = step;
    pinTop(); gpsStart(); layIndex();
    el.innerHTML = `
      <div class="pinned">
        <div class="roundnav">
          ${phoneBack ? `<button class="btn back onlyphone" data-act="${phoneBack}" aria-label="${phoneBack === 'step1' ? 'Back to score' : 'Previous hole'}">‹</button>` : ''}
          ${r.cur > 0 ? `<button class="btn back onlywide" data-act="prev" aria-label="Previous hole">‹</button>` : ''}
          <div class="mid"><b>Hole ${h.n} <span class="par">· Par ${h.par}</span></b><span><i class="tp" aria-label="Score to par">${st.n ? sgn(st.toPar) : 'E'}</i> Thru ${st.n}</span></div>
          ${step === 1 ? `<button class="btn pri onlyphone" data-act="step2"><span class="long">Next: putts</span><span class="short">Putts</span> →</button>` : `<button class="btn pri onlyphone" data-act="next">${nextLabel}</button>`}
          <button class="btn pri onlywide" data-act="next">${nextLabel}</button>
        </div>
        <div class="holedots" role="group" aria-label="Jump to hole">${r.holes.map((x, i) =>
          `<button data-act="hole" data-i="${i}" class="${i === r.cur ? 'cur' : x.done ? 'done' : ''}" aria-label="Hole ${x.n}${x.done ? ', ' + x.strokes : ''}">${x.n}</button>`).join('')}</div>
      </div>
      <div class="grid3">
        <div class="card holecard s1">
          <div class="meta"><span class="cname">${esc(r.course.name)}${r.course.tees ? ' · ' + esc(r.course.tees) : ''}</span>
            <span>${[h.yards && h.yards + ' yds', h.hcp && 'Handicap ' + h.hcp].filter(Boolean).join(' · ')}</span>
            ${holeEditBtn(r)}</div>
          <div id="playMap">${playMapHtml(r)}</div>
          <span class="label" id="lblScore">Your score</span>
          <div class="stepper" role="group" aria-labelledby="lblScore">
            <button data-act="strokes" data-d="-1" aria-label="One less stroke">−</button>
            <output aria-live="polite">${h.strokes}<small>${holeName(h.strokes - h.par)}</small></output>
            <button data-act="strokes" data-d="1" aria-label="One more stroke">+</button>
          </div>
          ${partnerSteppers(r, h)}
          <span class="label">Fairway</span>
          ${h.par >= 4 ? `<div class="choices" role="group" aria-label="Fairway">
            ${['left', 'hit', 'right', 'short'].map(f => `<button data-act="fw" data-v="${f}" aria-pressed="${h.fw === f}"><i aria-hidden="true">${{ left: '←', hit: '✓', right: '→', short: '↓' }[f]}</i>${{ left: 'Left', hit: 'Hit', right: 'Right', short: 'Short' }[f]}</button>`).join('')}
          </div>` : `<div class="par3note">Par 3: no fairway to hit. Your tee shot counts toward the green.</div>`}
          <span class="label">Club off the tee${h.par === 3 ? ' (into the green)' : ''} <small class="opt">optional</small></span>
          ${clubChips('teeClub', h.tee, 'Club off the tee', h.par === 3 ? 'appr' : 'tee', h.par === 3 ? h.yards : null)}
          ${shotPanel(r, h)}
        </div>
        <div class="card s2">
          <div class="eyebrow">Finishing hole ${h.n}</div>
          <h1>Add your putts</h1>
          <p class="sub">How many times did you putt?</p>
          <div class="putts" role="group" aria-label="Putts">
            ${[0, 1, 2, 3].map(n => `<button data-act="putts" data-v="${n}" aria-pressed="${h.putts === n}" ${n > maxPutts ? 'disabled style="opacity:.35"' : ''}>${n}</button>`).join('')}
            <button data-act="putts" data-v="4+" aria-pressed="${h.putts >= 4}" ${maxPutts < 4 ? 'disabled style="opacity:.35"' : ''} aria-label="Four or more putts${h.putts >= 4 ? ', now ' + h.putts : ''}">${h.putts >= 4 ? h.putts : '4+'}</button>
          </div>
          <div class="gir ${girOf(h) ? 'yes' : ''}"><i class="dot"></i><div>Green in regulation: ${girOf(h) ? 'Yes' : 'No'}<small>${h.strokes - h.putts} shot${h.strokes - h.putts === 1 ? '' : 's'} to the green, par ${h.par} allows ${h.par - 2}</small></div></div>
          ${h.par >= 4 ? `<span class="label">Club into the green <small class="opt">optional</small></span>${clubChips('apprClub', h.appr, 'Club into the green', 'appr', apprYards(h))}` : ''}
          <details class="more" ${h.pen || h.sand ? 'open' : ''}>
            <summary>Penalties and bunkers</summary>
            <span class="label" id="lblPen">Penalty strokes</span>
            <div class="stepper sm" role="group" aria-labelledby="lblPen">
              <button data-act="pen" data-d="-1" aria-label="One less penalty">−</button>
              <output>${h.pen || 0}</output>
              <button data-act="pen" data-d="1" aria-label="One more penalty">+</button>
            </div>
            <span class="label">Greenside bunker</span>
            <div class="choices two" role="group" aria-label="Were you in a greenside bunker?">
              <button data-act="sand" data-v="0" aria-pressed="${!h.sand}">No</button>
              <button data-act="sand" data-v="1" aria-pressed="${!!h.sand}">Yes</button>
            </div>
            <p class="note">Sand saves and up-and-downs are worked out for you from your score.</p>
          </details>
          <div class="sofar"><div class="eyebrow">Hole ${h.n} so far</div>${holeSoFar(h)}</div>
        </div>
        <div class="card s3">${summaryCard(r, true)}</div>
      </div>`;
    // Keep the hole you're on in view in the scrolling strip of hole numbers.
    const strip = $('.holedots', el), cur = strip && $('.cur', strip);
    if (cur) { const a = strip.getBoundingClientRect(), b = cur.getBoundingClientRect(); strip.scrollLeft += (b.left - a.left) - (a.width - b.width) / 2; }

    el.dataset.hole = r.id + ':' + r.cur;
    centerClubs(el, prevClubs._h === el.dataset.hole ? prevClubs : {});
  }
  // Club pickers scroll sideways. Keep the picked club (or the suggested one, before you pick) in the
  // middle of the row. The row is redrawn on every tap, so it starts from where it was and glides over.
  function clubScroll(el) { const m = { _h: el.dataset.hole }; $$('.clubs.pick', el).forEach(row => { m[row.getAttribute('aria-label')] = row.scrollLeft; }); return m; }
  function centerClubs(el, prev) {
    $$('.clubs.pick', el).forEach(row => {
      const b = $('[data-mid]', row); if (!b) return;
      const was = prev[row.getAttribute('aria-label')];
      const to = b.offsetLeft - row.offsetLeft - (row.clientWidth - b.offsetWidth) / 2;
      if (was == null) { row.scrollLeft = to; return; }
      row.scrollLeft = was;
      if (Math.abs(was - to) > 1) row.scrollTo({ left: to, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }
  // The round bar sticks just under the app header; its height changes with the safe area and screen size.
  function pinTop() { const t = $('.top'); if (t) document.documentElement.style.setProperty('--toph', t.offsetHeight + 'px'); }
  addEventListener('resize', pinTop);
  function startScreen() {
    const fin = db.rounds.filter(r => r.finished).length, again = againRound();
    return `${addHomeOffer() ? `<div class="addhome" role="note"><span>📲 <b>Put Golf Stats on your Home Screen.</b> One tap opens it full screen, like an app, even with no signal on the course.</span><button class="btn pri" data-act="addHome">${ah.ahCanPrompt() ? 'Install' : '📲 Add to Home Screen'}</button><button class="btn" data-act="addHomeLater">Not now</button></div>` : ''}<div class="grid3">${again ? againCard(again) : ''}
      <div class="card">
        <div class="eyebrow">Golf, made simple</div>
        <h1>Track every hole</h1>
        <p class="sub">Score, fairways, greens in regulation and putts, one tap at a time. Everything saves on this device.</p>
        ${startArt()}
        ${again ? '' : '<button class="btn pri wide" data-act="newRound">Start a round →</button>'}
        ${db.courses.length ? '' : `<p class="note" style="margin-top:14px">First time? Pick your course and tees, and tee off. Or <a href="#" data-act="sample">load sample rounds</a> to look around.</p>`}
      </div>
      ${again ? '' : `<div class="card">
        <div class="eyebrow">What you get</div>
        <h2>Every stat that matters</h2>
        <ul style="padding-left:1.2em;margin:0;line-height:1.9">
          <li>Fairways hit, and which way you miss</li>
          <li>Greens in regulation, worked out for you</li>
          <li>Putts, putts per green, three-putts</li>
          <li>Scrambling and sand saves</li>
          <li>Scoring on par 3s, 4s and 5s</li>
          <li>Trends over time and a handicap estimate</li>
        </ul>
      </div>`}
      <div class="card">
        <div class="eyebrow">Your game</div>
        <h2>${fin ? fin + ' round' + (fin === 1 ? '' : 's') + ' saved' : 'No rounds yet'}</h2>
        <p class="sub">${fin ? 'See your trends on the Stats tab.' : 'Your scorecards and trends show up here after your first round.'}</p>
        <div class="row">${fin ? `<button class="btn" data-go="stats">See stats</button><button class="btn" data-go="rounds">All rounds</button>` : `<button class="btn" data-go="courses">Add a course</button>`}</div>
        <p class="note" style="margin-top:18px">Free, no ads, no account. Back up with ⋯ → Export.</p>
      </div>
    </div>`;
  }
  // Start-screen pictures. Each person picks one in ⋯ → Settings (saved on this device only).
  const ART = [
    // 1. Fairway: the winding fairway and green (the original)
    () => `<svg viewBox="0 0 320 140" class="startart" role="img" aria-label="A winding fairway to the green">
      <rect width="320" height="140" rx="18" fill="#e3eee5"/>
      <path d="M26 112 C90 40 150 40 190 78 S 270 116 296 58" fill="none" stroke="#86ad8b" stroke-width="22" stroke-linecap="round"/>
      <circle cx="296" cy="58" r="18" fill="#a9cbab"/><circle cx="296" cy="58" r="9" fill="none" stroke="#24603f" stroke-width="4"/></svg>`,
    // 2. Flagstick: the green, the cup, a ball rolling in
    () => `<svg viewBox="0 0 320 140" class="startart" role="img" aria-label="A ball rolling toward the cup and flag">
      <rect width="320" height="140" rx="18" fill="#e3eee5"/>
      <ellipse cx="170" cy="112" rx="150" ry="26" fill="#a9cbab"/><ellipse cx="170" cy="112" rx="110" ry="17" fill="#bcd8be"/>
      <ellipse cx="196" cy="110" rx="9" ry="3.5" fill="#183d2b"/>
      <path d="M196 110 V22" stroke="#183d2b" stroke-width="4" stroke-linecap="round"/>
      <path d="M199 23 L250 38 L199 54 Z" fill="#c8102e"/>
      <path d="M70 118 Q130 122 182 112" fill="none" stroke="#24603f" stroke-width="2.5" stroke-dasharray="2 7" stroke-linecap="round"/>
      <circle cx="64" cy="117" r="9" fill="#fff" stroke="#9fb3a6" stroke-width="1.5"/></svg>`,
    // 3. Ball on a tee, with the flag far down the hole
    () => `<svg viewBox="0 0 320 140" class="startart" role="img" aria-label="A golf ball on a tee, flag in the distance">
      <defs><clipPath id="ballc"><circle cx="110" cy="62" r="34"/></clipPath></defs>
      <rect width="320" height="140" rx="18" fill="#e3eee5"/>
      <path d="M0 108 Q160 86 320 100 V122 Q320 140 302 140 H18 Q0 140 0 122 Z" fill="#86ad8b"/>
      <path d="M170 100 Q240 80 320 88 V100 Q240 96 170 104 Z" fill="#a9cbab"/>
      <path d="M262 84 V44" stroke="#183d2b" stroke-width="2.5"/><path d="M263 45 L284 51 L263 57Z" fill="#c8102e"/>
      <path d="M100 96 H120 L113 104 V128 L110 132 L107 128 V104 Z" fill="#f3ead2" stroke="#c9b98f" stroke-width="1.5" stroke-linejoin="round"/>
      <circle cx="110" cy="62" r="34" fill="#fff" stroke="#c9d6cc" stroke-width="2"/>
      <g clip-path="url(#ballc)" fill="#dfe8e1">${[...Array(42)].map((_, i) => { const x = 80 + (i % 7) * 10 + (Math.floor(i / 7) % 2) * 5, y = 34 + Math.floor(i / 7) * 10; return `<circle cx="${x}" cy="${y}" r="2.6"/>`; }).join('')}</g>
      <circle cx="98" cy="50" r="9" fill="#fff" opacity=".7"/></svg>`,
    // 4. Hole map: tee box, fairway, bunkers, water, green, with the shot line
    () => `<svg viewBox="0 0 320 140" class="startart" role="img" aria-label="Map of a golf hole with bunkers and water">
      <rect width="320" height="140" rx="18" fill="#a9cbab"/>
      <path d="M40 104 C100 104 120 46 190 46 S 270 70 282 60" fill="none" stroke="#86ad8b" stroke-width="38" stroke-linecap="round"/>
      <ellipse cx="150" cy="96" rx="26" ry="14" fill="#9cc6d9"/>
      <ellipse cx="214" cy="20" rx="20" ry="8" fill="#eadfbf"/><ellipse cx="292" cy="88" rx="14" ry="7" fill="#eadfbf"/>
      <circle cx="280" cy="58" r="22" fill="#c4e0c2"/>
      <rect x="22" y="94" width="26" height="20" rx="4" fill="#c4e0c2"/>
      <path d="M36 104 Q110 70 168 50 T 280 58" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="1 7" stroke-linecap="round"/>
      <circle cx="168" cy="50" r="4" fill="#fff"/>
      <path d="M280 58 V26" stroke="#183d2b" stroke-width="2.5"/><path d="M281 27 L300 33 L281 39Z" fill="#c8102e"/></svg>`,
    // 5. Scorecard and pencil
    () => `<svg viewBox="0 0 320 140" class="startart" role="img" aria-label="A golf scorecard with a pencil and ball">
      <rect width="320" height="140" rx="18" fill="#e3eee5"/>
      <g transform="rotate(-6 150 70)"><rect x="46" y="22" width="210" height="96" rx="8" fill="#fff" stroke="#c9d6cc" stroke-width="2"/>
      <rect x="46" y="22" width="210" height="20" rx="8" fill="#24603f"/><rect x="46" y="34" width="210" height="8" fill="#24603f"/>
      ${[...Array(9)].map((_, i) => `<text x="${70 + i * 21}" y="36" font-size="10" fill="#fff" text-anchor="middle" font-family="sans-serif" font-weight="700">${i + 1}</text>`).join('')}
      ${[0, 1, 2].map(r => `<line x1="52" x2="250" y1="${66 + r * 22}" y2="${66 + r * 22}" stroke="#e3eee5" stroke-width="1.5"/>`).join('')}
      ${[4, 5, 3, 4, 4, 3, 5, 4, 4].map((v, i) => `<text x="${70 + i * 21}" y="60" font-size="12" fill="#5b7264" text-anchor="middle" font-family="sans-serif">${v}</text>`).join('')}
      ${[4, 6, 2, 4, 5, 3, 5, 4, 3].map((v, i) => `<text x="${70 + i * 21}" y="82" font-size="13" fill="#183d2b" text-anchor="middle" font-family="sans-serif" font-weight="700">${v}</text>`).join('')}
      <circle cx="112" cy="78" r="8" fill="none" stroke="#c8102e" stroke-width="1.6"/><circle cx="238" cy="78" r="8" fill="none" stroke="#c8102e" stroke-width="1.6"/>
      <rect x="83" y="70" width="16" height="16" fill="none" stroke="#2c5f8a" stroke-width="1.6"/></g>
      <g transform="rotate(32 250 90)"><rect x="196" y="84" width="100" height="11" rx="2" fill="#f2c14e"/><path d="M296 84 L312 89.5 L296 95Z" fill="#f3ead2"/><path d="M306 87.5 L312 89.5 L306 91.5Z" fill="#183d2b"/><rect x="186" y="84" width="12" height="11" rx="2" fill="#e59a9a"/></g>
      <circle cx="276" cy="112" r="13" fill="#fff" stroke="#c9d6cc" stroke-width="2"/></svg>`,
  ];
  const ART_NAMES = ['Fairway', 'Flagstick', 'Ball on a tee', 'Hole map', 'Scorecard'];
  // Settings live under their own key, so importing a backup from another device never changes them.
  const SKEY = 'clsGolf.settings';
  const settings = (() => { let v = {}; try { v = JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) {} return Object.assign({ art: 5, goals: {} }, v); })();
  const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) {} };
  /* ---------- Usage counts (GoatCounter, off) ----------
     Off while STAT_CODE is empty: nothing is sent and Settings has no switch for it. The Terms
     page promises no visitor stats, so change that page before setting a GoatCounter code here.
     When on:
     One image request when the app opens (/golf) and the first time in a visit that a feature
     in STAT_ACTS is used (/golf/use/<name>). Only the feature's name: never rounds, courses,
     names or anything typed. No cookies. Off for http/localhost, test browsers, Do Not Track,
     and Settings → "Count which features are used". */
  const STAT_CODE = '';
  const STAT_ACTS = { newRound: 'round-start', playAgain: 'round-start', finish: 'round-finish', findCourse: 'find-course', listNear: 'near-me', oglSearch: 'online-search', newCourse: 'new-course', share: 'share-card', emailRound: 'email-round', print: 'print', markBall: 'gps-mark', bag: 'bag', editPlayers: 'playing-partners', settings: 'settings', syncOn: 'sync-on', sample: 'sample-rounds', ask: 'help-chat', howto: 'how-to', goAdmin: 'admin' };
  const statsOn = () => {
    return !!STAT_CODE && location.protocol === 'https:' && /(^|\.)apexfoundryworks\.com$/.test(location.hostname)
      && !navigator.webdriver && navigator.doNotTrack !== '1' && window.doNotTrack !== '1' && settings.stats !== false;
  };
  const statCount = (path, title, event) => { if (!statsOn()) return false;
    const q = new URLSearchParams({ p: '/golf' + (path ? '/' + path : ''), t: title || '', rnd: Math.random().toString(36).slice(2, 8) });
    if (event) q.set('e', 'true'); else { if (document.referrer) q.set('r', document.referrer); q.set('s', screen.width + ',' + screen.height + ',' + (devicePixelRatio || 1)); }
    try { new Image().src = `https://${STAT_CODE}.goatcounter.com/count?${q}`; } catch (e) { return false; } return true; };
  const statOnce = name => { let seen = []; try { seen = JSON.parse(sessionStorage.getItem('clsGolf.counted') || '[]'); } catch (e) {}
    if (seen.includes(name) || !statCount('use/' + name, name, true)) return; seen.push(name); try { sessionStorage.setItem('clsGolf.counted', JSON.stringify(seen)); } catch (e) {} };
  setTimeout(() => statCount('', document.title), 1200);
  window.golfStats = { statsOn, statCount, STAT_ACTS };
  const artIndex = () => (settings.art >= 1 && settings.art <= ART.length ? settings.art : 5);
  const startArt = () => ART[artIndex() - 1]();
  const cardPicker = () => `<div class="chips cardpick" role="radiogroup" aria-label="Scorecard style">${CARD_STYLES.map(([k, n]) => `<button role="radio" data-act="setCard" data-v="${k}" aria-checked="${cardStyle() === k}">${n}</button>`).join('')}</div>`;
  function settingsSheet() {
    sheet(`<h2>Settings</h2>
      <label class="field"><span>Your name (for playing partners)</span><input data-setting="name" maxlength="20" autocomplete="off" placeholder="You" value="${esc(settings.name || '')}"></label>
      <span class="label">My bag</span>
      <button class="btn wide" data-act="bag" style="justify-content:space-between">${bagSet() ? bag().length + ' clubs · ' + bag().slice(0, 4).join(', ') + (bag().length > 4 ? '…' : '') : 'Set up my bag'} ›</button>
      <span class="label">Scorecard style</span>
      ${cardPicker()}
      <span class="label">Start screen picture</span>
      <div class="artpick" role="radiogroup" aria-label="Start screen picture">${ART.map((f, i) => `<button role="radio" data-act="setArt" data-v="${i + 1}" aria-checked="${artIndex() === i + 1}">${f()}<span>${ART_NAMES[i]}</span></button>`).join('')}</div>
      <span class="label">Online search distance</span>
      <div class="chips" role="radiogroup" aria-label="Online search distance">${RADII.map(r => `<button role="radio" data-act="radius" data-v="${r}" aria-checked="${radius() === r}" aria-pressed="${radius() === r}">${r} mi</button>`).join('')}</div>
      <p class="note" style="margin-top:6px">How far <b>Look online near me</b> looks, in Find a course.</p>
      ${goalsForm()}
      ${adminSettings()}
      ${STAT_CODE ? `<span class="label">Usage counts</span>
      <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-setting="stats"${settings.stats === false ? '' : ' checked'} style="width:22px;height:22px"><span>Count which features are used</span></label>
      <p class="note" style="margin-top:2px">With GoatCounter: only a feature's name (like “start round”), never your rounds, courses or names. No cookies; Do Not Track is respected.</p>` : ''}
      <p class="note">Settings are saved on this device only, so each person can set up their own.</p>
      <div class="row end"><button class="btn pri" data-act="closeSettings">Done</button></div>`);
  }
  const golfBallArt = () => `<svg viewBox="0 0 320 110" class="holepic" style="height:110px" aria-hidden="true"><path d="M20 92 C90 30 150 30 190 64 S 270 96 300 46" fill="none" stroke="#86ad8b" stroke-width="20" stroke-linecap="round"/><circle cx="300" cy="46" r="16" fill="#a9cbab"/><circle cx="300" cy="46" r="8" fill="none" stroke="#24603f" stroke-width="4"/></svg>`;

  function setHole(fn) {
    const r = activeRound(); if (!r) return;
    const h = r.holes[r.cur];
    fn(h, r);
    if (h.putts > h.strokes - 1) h.putts = Math.max(0, h.strokes - 1);
    r.updated = Date.now(); save(); renderPlay();
  }
  function moveTo(r, i) {
    const to = Math.max(0, Math.min(r.holes.length - 1, i));
    if (to !== r.cur) r.gpsFrom = null; // a new hole starts a new chain of shots
    r.cur = to;
    step = 1; r.updated = Date.now(); save(); renderPlay(); window.scrollTo(0, 0);
  }


  /* ---------- Goals ---------- */
  // Each goal compares a round, scaled to 18 holes, with a target. Settings keep { on, t } per goal on this device.
  const GOALS = [
    { k: 'score', def: 90, step: 1, label: t => `Score under ${t}`, val: s => s.strokes / s.n * 18, ok: (v, t) => v < t, show: v => Math.round(v) },
    { k: 'putts', def: 32, step: 1, on: true, label: t => `Under ${t} putts`, val: s => s.putts / s.n * 18, ok: (v, t) => v < t, show: v => Math.round(v) },
    { k: 'fw', def: 50, step: 5, label: t => `Fairways ${t}%+`, val: s => s.fwN ? 100 * s.fwHit / s.fwN : null, ok: (v, t) => v >= t, show: v => Math.round(v) + '%' },
    { k: 'gir', def: 50, step: 5, label: t => `GIR ${t}%+`, val: s => 100 * s.gir / s.n, ok: (v, t) => v >= t, show: v => Math.round(v) + '%' },
    { k: 'updn', def: 40, step: 5, label: t => `Up & down ${t}%+`, val: s => s.scrN ? 100 * s.scrY / s.scrN : null, ok: (v, t) => v >= t, show: v => Math.round(v) + '%' },
    { k: 'three', def: 1, step: 1, label: t => `${t} or fewer 3-putts`, val: s => s.three / s.n * 18, ok: (v, t) => v <= t, show: v => Math.round(v) },
    { k: 'pen', def: 1, step: 1, label: t => `${t} or fewer penalties`, val: s => s.pen / s.n * 18, ok: (v, t) => v <= t, show: v => Math.round(v) },
  ];
  const goalCfg = g => { const c = settings.goals[g.k] || {}; return { on: c.on != null ? c.on : !!g.on, t: c.t != null ? c.t : g.def }; };
  // Results for a round's stats: [{ g, label, met, shown }] for each goal that is on. Needs at least 9 holes.
  function goalResults(st) {
    if (st.n < 9) return [];
    return GOALS.map(g => ({ g, c: goalCfg(g) })).filter(x => x.c.on).map(({ g, c }) => {
      const v = g.val(st);
      return { g, label: g.label(c.t), met: v != null && g.ok(v, c.t), shown: v == null ? '–' : g.show(v) };
    });
  }
  const goalChips = st => { const gr = goalResults(st); return gr.length ? `<span class="goals">${gr.map(x => `<span class="goal ${x.met ? 'met' : 'miss'}">${x.met ? '✓' : '✗'} ${esc(x.label)}</span>`).join('')}</span>` : ''; };
  function goalsCard(st) {
    const gr = goalResults(st);
    return `<div class="card"><div class="eyebrow">Your goals</div><h2>${gr.length ? gr.filter(x => x.met).length + ' of ' + gr.length + ' met' : 'Goals'}</h2>
      ${gr.length ? gr.map(x => `<div class="statline">${x.met ? '✓' : '✗'} ${esc(x.label)} <b>${x.shown}</b></div>`).join('') : `<p class="muted">${st.n < 9 ? 'Goals are checked once 9 holes are in.' : 'No goals turned on.'}</p>`}
      <p class="note">Counts are scaled to 18 holes. Change your goals in ⋯ → Settings.</p></div>`;
  }
  function goalsForm() {
    return `<span class="label">Goals</span><p class="note" style="margin-top:-4px">Turn on the goals you want. Each round card and scorecard shows ✓ or ✗.</p>
      <div class="goalform">${GOALS.map(g => { const c = goalCfg(g); return `<div class="goalrow">
        <label><input type="checkbox" data-goal="${g.k}" ${c.on ? 'checked' : ''}> <span>${esc(g.label(c.t))}</span></label>
        <div class="stepper sm"><button data-act="goalT" data-k="${g.k}" data-d="-${g.step}" aria-label="Lower target">−</button><output>${c.t}</output><button data-act="goalT" data-k="${g.k}" data-d="${g.step}" aria-label="Raise target">+</button></div></div>`; }).join('')}</div>`;
  }


  /* ---------- Strokes gained (simple estimate) ---------- */
  // Real strokes gained needs every shot's distance. This estimate uses the stats you enter on each hole and
  // compares them with a typical scratch or bogey golfer. The four parts always add up to the total.
  const SG_BASE = {
    scratch: { name: 'Scratch golfer', over: 0, fw: 0.60, gir: 0.67, ppg: 1.80, pngir: 1.50, pen: 0.3 },
    bogey: { name: 'Bogey golfer', over: 1, fw: 0.45, gir: 0.22, ppg: 2.05, pngir: 1.80, pen: 1.2 },
  };
  const SG_FW = 0.8;   // strokes a fairway is worth versus a miss
  const SG_GIR = 1.0;  // strokes a green in regulation is worth versus a miss (the extra chip)
  // Strokes gained per 18 holes for a set of holes: { total, tee, approach, short, putting, n }
  function strokesGained(holes, baseKey) {
    const B = SG_BASE[baseKey] || SG_BASE.scratch, s = stats(holes);
    if (!s.n) return null;
    const k = 18 / s.n;
    const total = (s.par + B.over * s.n) - s.strokes;
    const putting = (s.gir * B.ppg + (s.n - s.gir) * B.pngir) - s.putts;
    const tee = (s.fwN ? SG_FW * (s.fwHit - B.fw * s.fwN) : 0) + (B.pen * s.n / 18 - s.pen);
    const approach = SG_GIR * (s.gir - B.gir * s.n);
    const short = total - putting - tee - approach;
    const f = v => Math.round(v * k * 10) / 10;
    return { total: f(total), tee: f(tee), approach: f(approach), short: f(short), putting: f(putting), n: s.n };
  }
  const sgBase = () => (SG_BASE[settings.sgBase] ? settings.sgBase : 'scratch');
  function sgCard(holes, sub) {
    const g = strokesGained(holes, sgBase());
    if (!g || g.n < 9) return `<div class="card"><div class="eyebrow">Strokes gained</div><h2>Where your strokes go</h2><p class="muted">Shows once 9 holes are in.</p></div>`;
    const parts = [['Off the tee', g.tee], ['Approach', g.approach], ['Short game', g.short], ['Putting', g.putting]];
    const max = Math.max(1, ...parts.map(p => Math.abs(p[1])), Math.abs(g.total) / 2);
    const worst = parts.slice().sort((a, b) => a[1] - b[1])[0], best = parts.slice().sort((a, b) => b[1] - a[1])[0];
    const row = (name, v, cls) => `<div class="sgrow ${cls || ''}"><span>${name}</span><div class="sgbar"><i class="${v >= 0 ? 'pos' : 'neg'}" style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${Math.min(50, 50 * Math.abs(v) / max)}%"></i></div><b class="${v >= 0 ? 'pos' : 'neg'}">${sgn1(v)}</b></div>`;
    return `<div class="card"><div class="eyebrow">Strokes gained · estimate</div><h2>Where your strokes go</h2>
      <div class="chips" role="group" aria-label="Compare with" style="margin-bottom:8px">${Object.keys(SG_BASE).map(k => `<button data-act="sgBase" data-v="${k}" aria-pressed="${sgBase() === k}">vs ${SG_BASE[k].name.replace(' golfer', '')}</button>`).join('')}</div>
      ${parts.map(p => row(p[0], p[1])).join('')}${row('Total', g.total, 'tot')}
      <p class="sgsum">${worst[1] < 0 ? `<b>${worst[0]}</b> costs you the most (${sgn1(worst[1])}).` : 'You beat the baseline everywhere.'}${best[1] > 0 ? ` <b>${best[0]}</b> is your strength (${sgn1(best[1])}).` : ''}</p>
      <p class="note">Per 18 holes${sub ? ', ' + sub : ''}, compared with a ${SG_BASE[sgBase()].name.toLowerCase()}. + means strokes gained, − strokes lost. It's an estimate from fairways, greens, putts and penalties, since the app doesn't track shot distances.</p></div>`;
  }

  /* ---------- Playing partners, skins and Nassau ---------- */
  // A round can have up to 3 other players: r.players = [{ name, hcp }], and each hole keeps their scores in
  // h.ps (same order). Games live in r.games = { skins, skinAmt, nassau, nassauAmt, strokes }.
  // With games.strokes on, r.hcp (you) and players[].hcp are strokes over 18 holes and the games use net scores.
  const MAX_OTHERS = 3;
  const myName = () => (settings.name || '').trim() || 'You';
  const others = r => (r.players || []).filter(p => p && p.name);
  const hasGroup = r => others(r).length > 0;
  const groupNames = r => [myName(), ...others(r).map(p => p.name)];
  const scoreOf = (h, p) => p === 0 ? h.strokes : ((h.ps && h.ps[p - 1]) || h.par);
  // Handicap strokes for the games. The lowest handicap plays at scratch and everyone else gets the difference (half of it
  // for a 9-hole round), on the hardest holes first. Returns null when strokes are off, { why } when something is missing
  // (the games then use gross scores), or { give: strokes per player, holes: [player][hole index] }.
  function gameStrokes(r) {
    if (!(r.games && r.games.strokes) || !hasGroup(r)) return null;
    const names = groupNames(r), hcps = [r.hcp, ...others(r).map(p => p.hcp)];
    const miss = names.filter((_, p) => !Number.isFinite(hcps[p]));
    if (miss.length) return { why: `No handicap for ${miss.join(', ')} yet. Add it with Players and games` };
    const low = Math.min(...hcps), give = hcps.map(v => r.holes.length > 9 ? v - low : Math.round((v - low) / 2));
    const holes = give.map(n => allot(r.holes, n));
    if (holes.some(x => !x)) return { why: 'This round has no hole handicaps, so the app can\u2019t tell which holes get a stroke. Add them with Edit par on the hole screen' };
    return { give, holes };
  }
  // The score the games use: gross, or net when strokes are on.
  function gameScore(r) {
    const gs = gameStrokes(r), at = new Map(r.holes.map((h, i) => [h, i]));
    return (h, p) => scoreOf(h, p) - (gs && gs.holes ? gs.holes[p][at.get(h)] : 0);
  }
  // Skins: the lowest score on a hole wins a skin, but only if nobody ties it. A tie carries the skin to the next hole.
  function skins(r) {
    const N = groupNames(r).length, won = Array(N).fill(0), log = [], score = gameScore(r);
    let carry = 1;
    r.holes.forEach(h => {
      if (!h.done) return;
      const sc = Array.from({ length: N }, (_, p) => score(h, p)), lo = Math.min(...sc), at = sc.map((s, p) => s === lo ? p : -1).filter(p => p >= 0);
      if (at.length === 1) { won[at[0]] += carry; log.push({ n: h.n, p: at[0], v: carry }); carry = 1; }
      else { log.push({ n: h.n, p: -1, v: 0 }); carry++; }
    });
    return { won, log, carry: carry - 1 };
  }
  // Nassau: three bets, front 9, back 9 and the full 18 (one bet for a 9-hole round). Lowest total wins; a tie pushes.
  function nassau(r) {
    const N = groupNames(r).length, score = gameScore(r);
    const segs = r.holes.length > 9 ? [['Front 9', r.holes.slice(0, 9)], ['Back 9', r.holes.slice(9)], ['Overall', r.holes]] : [['Match', r.holes]];
    return segs.map(([name, hs]) => {
      const tot = Array.from({ length: N }, (_, p) => hs.filter(h => h.done).reduce((a, h) => a + score(h, p), 0));
      const played = hs.filter(h => h.done).length, over = played === hs.length;
      const lo = Math.min(...tot), at = tot.map((t, p) => t === lo ? p : -1).filter(p => p >= 0);
      return { name, tot, played, size: hs.length, over, winner: played && at.length === 1 ? at[0] : -1 };
    });
  }
  // Money: each skin, and each Nassau bet that is over, is paid to the winner by every other player.
  function settle(r) {
    const N = groupNames(r).length, net = Array(N).fill(0), g = r.games || {};
    const pay = (w, amt) => net.forEach((_, p) => { net[p] += p === w ? amt * (N - 1) : -amt; });
    if (g.skins && g.skinAmt) skins(r).log.forEach(x => { if (x.p >= 0) pay(x.p, x.v * g.skinAmt); });
    if (g.nassau && g.nassauAmt) nassau(r).forEach(s => { if (s.over && s.winner >= 0) pay(s.winner, g.nassauAmt); });
    return net.map(v => Math.round(v * 100) / 100);
  }
  const money = v => (v < 0 ? '−' : v > 0 ? '+' : '') + '$' + (Math.abs(v) % 1 ? Math.abs(v).toFixed(2) : Math.abs(v));
  function gamesCard(r) {
    if (!hasGroup(r)) return '';
    const names = groupNames(r), g = r.games || {};
    const done = r.holes.filter(h => h.done);
    const tot = names.map((_, p) => done.reduce((a, h) => a + scoreOf(h, p), 0));
    const par = done.reduce((a, h) => a + h.par, 0);
    const gs = gameStrokes(r), on = !!(gs && gs.holes), score = gameScore(r);
    const net = names.map((_, p) => done.reduce((a, h) => a + score(h, p), 0)), rank = on ? net : tot;
    const order = names.map((_, p) => p).sort((a, b) => rank[a] - rank[b]);
    let html = `<div class="card gamescard"><div class="eyebrow">Your group</div><h2>Leaderboard</h2>
      ${order.map((p, i) => `<div class="statline"><span>${i === 0 || rank[p] !== rank[order[i - 1]] ? i + 1 : '='}. ${esc(names[p])}</span><b>${!par ? '–' : on ? net[p] + ' net <small>· ' + tot[p] + ' gross</small>' : tot[p] + ' <small>· ' + sgn(tot[p] - par) + '</small>'}</b></div>`).join('')}`;
    if (gs && gs.why) html += `<p class="note warnnote">${esc(gs.why)}. Until then the games use gross scores.</p>`;
    if (on) {
      const where = p => { const by = {}; gs.holes[p].forEach((k, i) => { if (k) (by[k] = by[k] || []).push(r.holes[i].n); });
        return Object.keys(by).sort((a, b) => b - a).map(k => (by[k].length === r.holes.length ? 'every hole' : 'holes ' + by[k].join(', ')) + (+k > 1 ? ` (${k} each)` : '')).join('; '); };
      html += `<h3>Handicap strokes</h3>${names.map((nm, p) => `<div class="statline"><span>${esc(nm)}</span><b>${gs.give[p] || 'none'}</b></div>${gs.give[p] ? `<p class="note strokeholes">${where(p)}</p>` : ''}`).join('')}`;
    }
    if (g.skins) {
      const s = skins(r);
      html += `<h3>Skins${g.skinAmt ? ` <small class="muted">· ${money(g.skinAmt).replace('+', '')} a skin</small>` : ''}</h3>
        ${s.log.length ? `<div class="skinstrip" role="list" aria-label="Skins by hole">${s.log.map(x => `<span role="listitem" class="${x.p < 0 ? 'tie' : x.p === 0 ? 'me' : ''}" aria-label="Hole ${x.n}: ${x.p < 0 ? 'tied, carries over' : esc(names[x.p]) + ' wins ' + x.v}">${x.n}<b>${x.p < 0 ? '–' : esc(names[x.p].slice(0, 3))}</b>${x.v > 1 ? `<i>×${x.v}</i>` : ''}</span>`).join('')}</div>` : ''}
        ${names.map((nm, p) => `<div class="statline"><span>${esc(nm)}</span><b>${s.won[p]} skin${s.won[p] === 1 ? '' : 's'}</b></div>`).join('')}
        ${s.carry ? `<p class="note">${s.carry} skin${s.carry === 1 ? '' : 's'} carrying over${r.holes.every(h => h.done) ? ' with nobody left to win ' + (s.carry === 1 ? 'it' : 'them') : ''}.</p>` : ''}`;
    }
    if (g.nassau) {
      html += `<h3>Nassau${g.nassauAmt ? ` <small class="muted">· ${money(g.nassauAmt).replace('+', '')} a bet</small>` : ''}</h3>
        ${nassau(r).map(s => `<div class="statline"><span>${s.name}</span><b>${!s.played ? '<small>not started</small>' : s.winner < 0 ? (s.over ? 'Push (tie)' : 'All square <small>· thru ' + s.played + '</small>') : esc(names[s.winner]) + (s.over ? ' wins' : ' leads') + ` <small>· ${s.tot[s.winner]}${s.over ? '' : ' thru ' + s.played}</small>`}</b></div>`).join('')}`;
    }
    if ((g.skins && g.skinAmt) || (g.nassau && g.nassauAmt)) {
      const owed = settle(r);
      html += `<h3>Money</h3>${names.map((nm, p) => `<div class="statline"><span>${esc(nm)}</span><b class="${owed[p] > 0 ? 'pos' : owed[p] < 0 ? 'neg' : ''}">${money(owed[p])}</b></div>`).join('')}
        <p class="note">The winner of each skin and each finished Nassau bet is paid by every other player. ${on ? 'Skins and Nassau use net scores: gross minus handicap strokes.' : 'Scores are gross (no handicap strokes).'}</p>`;
    }
    return html + '</div>';
  }
  // The form used in Start a round and in Players and games.
  function playersForm(r) {
    const ps = r ? others(r) : [], g = (r && r.games) || {};
    const hv = v => Number.isFinite(v) ? (v < 0 ? '+' + -v : v) : '';
    const hin = (i, v, who) => `<input class="hin" data-phcp="${i}" inputmode="tel" maxlength="3" autocomplete="off" placeholder="Hcp" aria-label="${who} handicap" value="${hv(v)}">`;
    const past = [...new Set(db.rounds.flatMap(x => others(x).map(p => p.name)))].slice(0, 40);
    return `<span class="label">Playing with <small style="text-transform:none;letter-spacing:0">(optional, up to 3)</small></span>
      <datalist id="pastPlayers">${past.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="pnames">${[0, 1, 2].map(i => `<div class="pnrow"><input data-pname="${i}" list="pastPlayers" maxlength="20" autocomplete="off" placeholder="Player ${i + 2}" aria-label="Player ${i + 2} name" value="${esc(ps[i] ? ps[i].name : '')}">${hin(i + 1, ps[i] && ps[i].hcp, 'Player ' + (i + 2))}</div>`).join('')}</div>
      <span class="label">Games</span>
      <div class="gamerow"><label><input type="checkbox" data-game="skins" ${g.skins ? 'checked' : ''}> Skins</label><label class="amt">$ <input data-amt="skinAmt" inputmode="decimal" placeholder="0" value="${g.skinAmt || ''}" aria-label="Dollars per skin"> a skin</label></div>
      <div class="gamerow"><label><input type="checkbox" data-game="nassau" ${g.nassau ? 'checked' : ''}> Nassau</label><label class="amt">$ <input data-amt="nassauAmt" inputmode="decimal" placeholder="0" value="${g.nassauAmt || ''}" aria-label="Dollars per Nassau bet"> a bet</label></div>
      <div class="gamerow"><label><input type="checkbox" data-game="strokes" ${g.strokes ? 'checked' : ''}> Use handicap strokes</label></div>
      <div class="hcpbox" ${g.strokes ? '' : 'hidden'}><label class="pnrow"><span>${esc(myName())}</span>${hin(0, r ? r.hcp : null, 'Your')}</label>
        <p class="note">Type each player's handicap as strokes over 18 holes (+2 for a plus player). The lowest plays at scratch and the others get the difference, on the hardest holes.<span class="hcphint"></span></p></div>
      <p class="note">Games count when you play with at least one other person. Leave $ empty to play for fun.</p>`;
  }
  // "12" is 12 strokes, "+2" (or "-2") is a plus player. null when empty or not a number.
  function parseHcp(t) {
    const m = /^([+\-−]?)\s*(\d{1,2})$/.exec(String(t).trim());
    return m ? Math.max(-10, Math.min(54, m[1] ? 0 - +m[2] : +m[2])) : null;
  }
  // Your strokes over 18 holes on this course, from your own handicap estimate.
  function myStrokes(c) {
    const hi = handicapIndex();
    if (hi.value == null || hi.sample || !c) return null;
    const nine = c.holes.length === 9, par = c.holes.reduce((a, h) => a + h.par, 0) * (nine ? 2 : 1);
    if (!(c.rating > 0 && c.slope > 0)) return Math.max(-10, Math.min(54, Math.round(hi.value)));
    const rating = nine && c.rating < 50 ? c.rating * 2 : c.rating;
    return Math.max(-10, Math.min(54, Math.round(hi.value * c.slope / 113 + rating - par)));
  }
  // Wires the handicap boxes: they show with the checkbox, your own box starts at your estimate for the course,
  // and a name you've played with before brings back the handicap it had last time.
  function wirePlayersForm(courseNow) {
    const box = $('[data-game=strokes]'), mine = $('[data-phcp="0"]'), form = $('.pnames');
    let auto = mine.value === '';
    const show = () => {
      $('.hcpbox').hidden = !box.checked; form.classList.toggle('withhcp', box.checked);
      const v = box.checked ? myStrokes(courseNow()) : null;
      if (auto && box.checked) mine.value = v == null ? '' : v < 0 ? '+' + -v : v;
      $('.hcphint').textContent = v == null ? '' : ` Your handicap estimate gives you ${v < 0 ? '+' + -v : v} here.`;
    };
    box.addEventListener('change', show); mine.addEventListener('input', () => { auto = false; });
    $$('[data-pname]').forEach((el, i) => el.addEventListener('change', () => {
      const h = $(`[data-phcp="${i + 1}"]`), name = el.value.trim().toLowerCase();
      if (h.value || !name) return;
      const seen = db.rounds.slice().sort((a, b) => b.updated - a.updated).flatMap(others).find(p => p.name.toLowerCase() === name && Number.isFinite(p.hcp));
      if (seen) h.value = seen.hcp < 0 ? '+' + -seen.hcp : seen.hcp;
    }));
    show(); return show;
  }
  function readPlayersForm(r) {
    const seen = new Set(), hcpAt = i => { const el = $(`[data-phcp="${i}"]`); return el ? parseHcp(el.value) : null; };
    const list = $$('[data-pname]').map((el, i) => ({ name: el.value.trim(), hcp: hcpAt(i + 1) })).filter(p => p.name && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase())).slice(0, MAX_OTHERS);
    const names = list.map(p => p.name);
    const old = others(r);
    // Keep each player's scores when their name stays; new names start at par.
    const keep = names.map(n => old.findIndex(p => p.name === n));
    r.holes.forEach(h => { const prev = h.ps || []; h.ps = names.map((_, i) => keep[i] >= 0 && prev[keep[i]] ? prev[keep[i]] : h.par); });
    r.players = list.map(p => p.hcp == null ? { name: p.name } : p);
    r.hcp = hcpAt(0);
    const amt = k => { const el = $(`[data-amt="${k}"]`), v = el ? parseFloat(el.value) : NaN; return isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null; };
    const chk = k => { const el = $(`[data-game="${k}"]`); return !!(el && el.checked); };
    r.games = { skins: chk('skins'), skinAmt: amt('skinAmt'), nassau: chk('nassau'), nassauAmt: amt('nassauAmt'), strokes: chk('strokes') };
  }
  function playersSheet(r) {
    sheet(`<h2>Players and games</h2><p class="sub">${esc(r.course.name)}, ${fmtDate(r.date)}. You show up as “${esc(myName())}”; change it in ⋯ → Settings.</p>
      ${playersForm(r)}
      <div class="row end"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="savePlayers" data-r="${r.id}">Save</button></div>`);
    wirePlayersForm(() => ({ ...r.course, holes: r.course.size === 18 && r.holes.length === 9 ? [...r.holes, ...r.holes] : r.holes }));
  }
  // Partner score steppers on the hole card.
  function partnerSteppers(r, h) {
    if (!hasGroup(r)) return '';
    const gs = gameStrokes(r), at = r.holes.indexOf(h);
    const gets = gs && gs.holes ? groupNames(r).map((nm, p) => [nm, gs.holes[p][at]]).filter(x => x[1]) : null;
    const line = !gets ? '' : `<p class="note holestrokes">${gets.length ? 'Strokes here: ' + gets.map(([nm, k]) => `<b>${esc(nm)}</b> ${k}`).join(', ') : 'No handicap strokes on this hole'}</p>`;
    return `<span class="label">Your group</span>${line}<div class="pscores">${others(r).map((p, i) => { const v = scoreOf(h, i + 1); return `<div class="prow">
      <span class="pn">${esc(p.name)}</span>
      <div class="stepper sm" role="group" aria-label="${esc(p.name)} score">
        <button data-act="pstroke" data-p="${i}" data-d="-1" aria-label="One less for ${esc(p.name)}">−</button>
        <output>${v}<small>${holeName(v - h.par)}</small></output>
        <button data-act="pstroke" data-p="${i}" data-d="1" aria-label="One more for ${esc(p.name)}">+</button>
      </div></div>`; }).join('')}</div>`;
  }

  /* ---------- Clubs and GPS shot distances ---------- */
  // Per hole: h.tee = club off the tee, h.appr = club into the green (par 4/5; on a par 3 the tee shot is the approach).
  // h.shots = [{ club, yds, from: {lat, lng}, to: {lat, lng}, t }] measured with "Mark ball". All optional.
  // Every club you can put in your bag, longest to shortest. 'Hybrid' is the old generic hybrid from
  // before numbered hybrids; it stays so rounds saved with it still show up in the Clubs card.
  const CLUB_GROUPS = [
    ['Woods', ['Driver', '2W', '3W', '4W', '5W', '7W', '9W']],
    ['Hybrids', ['2H', '3H', '4H', '5H', '6H', '7H']],
    ['Irons', ['1i', '2i', '3i', '4i', '5i', '6i', '7i', '8i', '9i']],
    ['Wedges', ['PW', 'GW', 'AW', 'SW', 'LW']],
    ['Wedges by loft', ['46°', '48°', '50°', '52°', '54°', '56°', '58°', '60°', '62°', '64°', '69°']],
  ];
  const CLUBS = CLUB_GROUPS.flatMap(g => g[1]);
  CLUBS.splice(CLUBS.indexOf('7H') + 1, 0, 'Hybrid');
  const DEFAULT_BAG = ['Driver', '3W', '5W', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];
  const bagSet = () => Array.isArray(settings.bag) && settings.bag.length > 0;
  const bag = () => { const b = bagSet() ? settings.bag : DEFAULT_BAG; return CLUBS.filter(c => b.includes(c)); };
  // The club to put in the middle of a picker when none is picked yet: Driver off a par 4/5 tee,
  // otherwise the bag club whose measured average is closest to the yards left (or a mid iron).
  function suggestClub(list, kind, yards) {
    if (!list.length) return null;
    if (kind === 'tee') return list.includes('Driver') ? 'Driver' : list[0];
    let best = null, gap = Infinity;
    if (yards > 0) clubStats(db.rounds.flatMap(r => r.holes)).forEach(s => { if (s.avg && list.includes(s.club) && Math.abs(s.avg - yards) < gap) { gap = Math.abs(s.avg - yards); best = s.club; } });
    return best || (list.includes('7i') ? '7i' : list[Math.floor(list.length / 2)]);
  }
  // Yards left for the approach on a par 4, when the tee shot was measured with Mark ball.
  const apprYards = h => h.par === 4 && h.yards && h.shots && h.shots[0] ? h.yards - h.shots[0].yds : null;
  function clubChips(act, cur, label, kind, yards) {
    const inBag = bag(), list = CLUBS.filter(c => inBag.includes(c) || c === cur);
    const mid = cur || suggestClub(list, kind, yards);
    return `<div class="clubs pick" role="group" aria-label="${label}">${list.map(c => `<button data-act="${act}" data-v="${c}" aria-pressed="${cur === c}"${c === mid ? ' data-mid="1"' : ''}>${c}</button>`).join('')}</div>
      <button class="bagedit" data-act="bag">${bagSet() ? `My bag · ${inBag.length} club${inBag.length === 1 ? '' : 's'}` : 'Set up my bag'} ›</button>`;
  }
  // Redraw the bag sheet where it was scrolled, and the hole screen behind it so its pickers match.
  let bagFrom = null;
  function bagChanged() {
    const p = $('#sheet .panel'), top = p ? p.scrollTop : 0;
    bagSheet(); const q = $('#sheet .panel'); if (q) q.scrollTop = top;
    if (view === 'play') renderPlay();
  }
  // My bag: pick the clubs you carry; only these show in the club pickers on the hole screen.
  function bagSheet() {
    const b = bag(), n = b.length;
    sheet(`<h2>My bag</h2>
      <p class="sub">Tap the clubs you carry. Only these show when you pick your club off the tee and into the green.</p>
      <p class="bagcount ${n > 14 ? 'over' : ''}" aria-live="polite"><b>${n}</b> club${n === 1 ? '' : 's'} in your bag${n > 14 ? ' · the rules allow 14 (plus a putter is not counted here)' : ''}</p>
      ${CLUB_GROUPS.map(([g, cs]) => `<span class="label">${g}</span>
      <div class="clubs wrap" role="group" aria-label="${g}">${cs.map(c => `<button data-act="bagClub" data-v="${c}" aria-pressed="${b.includes(c)}">${c}</button>`).join('')}</div>`).join('')}
      ${b.includes('Hybrid') ? `<span class="label">Older</span><div class="clubs wrap"><button data-act="bagClub" data-v="Hybrid" aria-pressed="true">Hybrid</button></div>` : ''}
      <p class="note">Your bag is saved on this device. Putter isn't listed: putts are counted on their own.</p>
      <div class="row end"><button class="btn" data-act="bagReset">Use the standard set</button><button class="btn pri" data-act="closeBag">Done</button></div>`);
  }
  // Great-circle distance in yards (haversine). Good to a few yards at golf distances.
  function yardsBetween(a, b) {
    const R = 6371008.8, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h)) * 1.0936133;
  }
  // GPS: watch only while a round is on screen. Keep the last few good fixes (accuracy ≤ GPS_OK m) and average them.
  const GPS_OK = 12;
  let gpsWatch = null, gpsFixes = [], gpsLast = null, gpsErr = '';
  function gpsStart() {
    if (gpsWatch != null || !navigator.geolocation) return;
    gpsErr = '';
    gpsWatch = navigator.geolocation.watchPosition(p => {
      gpsLast = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
      if (gpsLast.acc <= GPS_OK) { gpsFixes.push(gpsLast); gpsFixes = gpsFixes.filter(f => Date.now() - f.t < 8000).slice(-4); }
      updateGpsUI();
    }, e => { gpsErr = e.code === 1 ? 'Location is off for this site. ' + locationHow() : 'Waiting for GPS…'; updateGpsUI(); },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function gpsStop() { if (gpsWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gpsFixes = []; gpsLast = null; }
  function gpsFix() {
    const last = gpsFixes[gpsFixes.length - 1];
    if (!last || Date.now() - last.t > 8000) return null;
    // Average only the recent fixes that agree with the latest one (within 6 m), so walking doesn't smear the spot.
    const fs = gpsFixes.filter(f => Date.now() - f.t < 8000 && yardsBetween(f, last) < 6.6);
    return { lat: fs.reduce((a, f) => a + f.lat, 0) / fs.length, lng: fs.reduce((a, f) => a + f.lng, 0) / fs.length, acc: Math.min(...fs.map(f => f.acc)) };
  }
  function gpsStatus() {
    if (!navigator.geolocation) return 'GPS isn’t available in this browser.';
    if (gpsErr && !gpsLast) return gpsErr;
    if (!gpsLast) return 'Finding GPS…';
    return gpsLast.acc <= GPS_OK ? `GPS ready (±${Math.round(gpsLast.acc * 1.09)} yds)` : `Waiting for a better GPS signal (±${Math.round(gpsLast.acc * 1.09)} yds)`;
  }
  // The club a new shot belongs to: the first shot on a hole is the tee club, the next is the approach club.
  const shotClub = h => (!h.shots || !h.shots.length) ? (h.tee || null) : (h.par >= 4 ? h.appr || null : null);
  function shotPanel(r, h) {
    const shots = h.shots || [];
    return `<div class="shotpanel" id="shotPanel">
      <div class="shotrow"><span class="label" style="margin:0">Shot distance</span><span class="gps">${esc(gpsStatus())}</span></div>
      ${shots.length ? `<div class="shotlist">${shots.map((s, i) => `<span class="shot"><b>${s.yds}</b> yds${s.club ? ' · ' + esc(s.club) : ''}<button data-act="delShot" data-i="${i}" aria-label="Remove ${s.yds} yard shot">×</button></span>`).join('')}</div>` : ''}
      <button class="btn wide markball${r.gpsFrom ? ' pri' : ''}" data-act="markBall">${r.gpsFrom ? '📍 At your ball: tap to measure' : '📍 Mark where you hit from'}</button>
      ${r.gpsFrom ? `<button class="linkbtn" data-act="cancelMark">Cancel</button>` : `<p class="note" style="margin:6px 0 0">Tap where you hit from, walk to your ball, tap again. Each measured shot starts the next one.</p>`}
    </div>`;
  }
  function updateGpsUI() { const g = $('#shotPanel .gps'); if (g) g.textContent = gpsStatus(); }
  function markBall() {
    const r = activeRound(); if (!r) return;
    const f = gpsFix();
    if (!f) { toast(gpsLast ? 'GPS isn’t accurate enough yet. Hold on a few seconds and try again.' : gpsStatus()); return; }
    const h = r.holes[r.cur];
    if (!r.gpsFrom) { r.gpsFrom = { lat: f.lat, lng: f.lng }; r.updated = Date.now(); save(); renderPlay(); toast('Start marked. Tap again at your ball.'); return; }
    const yds = Math.round(yardsBetween(r.gpsFrom, f));
    if (yds < 5) { toast('That’s only a few yards. Walk to your ball, then tap.'); return; }
    if (yds > 450) { toast(`That reads ${yds} yds, which looks wrong. Tap Cancel and mark again.`); return; }
    h.shots = h.shots || [];
    h.shots.push({ club: shotClub(h), yds, from: r.gpsFrom, to: { lat: f.lat, lng: f.lng }, t: Date.now() });
    r.gpsFrom = { lat: f.lat, lng: f.lng };
    r.updated = Date.now(); save(); renderPlay(); toast(`${yds} yds${h.shots[h.shots.length - 1].club ? ' with ' + h.shots[h.shots.length - 1].club : ''}.`);
  }
  // Per-club numbers over a set of holes: tee clubs (fairways), approach clubs (greens), measured distances.
  function clubStats(holes) {
    const m = {};
    const get = c => (m[c] = m[c] || { club: c, tee: 0, fwN: 0, fwHit: 0, fwL: 0, fwR: 0, appr: 0, gir: 0, yds: [] });
    holes.forEach(h => {
      if (!h.done) return;
      if (h.tee) { const s = get(h.tee); s.tee++; if (h.par >= 4 && h.fw) { s.fwN++; if (h.fw === 'hit') s.fwHit++; else if (h.fw === 'left') s.fwL++; else if (h.fw === 'right') s.fwR++; } if (h.par === 3) { s.appr++; if (girOf(h)) s.gir++; } }
      if (h.appr && h.par >= 4) { const s = get(h.appr); s.appr++; if (girOf(h)) s.gir++; }
      (h.shots || []).forEach(sh => { if (sh.club) get(sh.club).yds.push(sh.yds); });
    });
    return CLUBS.map(c => m[c]).filter(Boolean).map(s => {
      const y = s.yds.slice().sort((a, b) => a - b), n = y.length;
      const avg = n ? Math.round(y.reduce((a, b) => a + b, 0) / n) : null;
      const lo = n >= 4 ? y[Math.floor(n * 0.25)] : null, hi = n >= 4 ? y[Math.ceil(n * 0.75) - 1] : null;
      const miss = s.fwN - s.fwHit ? (s.fwL > s.fwR ? 'left' : s.fwR > s.fwL ? 'right' : 'both ways') : null;
      return { ...s, n, avg, long: n ? y[n - 1] : null, lo, hi, miss };
    });
  }
  function clubsCard(holes, sub) {
    const cs = clubStats(holes);
    if (!cs.length) return '';
    return `<div class="card clubscard"><div class="eyebrow">Clubs${sub ? ' · ' + sub : ''}</div><h2>Your bag</h2>
      <table class="ctable"><thead><tr><th>Club</th><th>Avg yds</th><th>Long</th><th>Result</th></tr></thead><tbody>
      ${cs.map(s => `<tr><td><b>${esc(s.club)}</b></td>
        <td>${s.avg != null ? s.avg : '–'}${s.lo != null ? `<small class="muted"><br>${s.lo}–${s.hi}</small>` : ''}</td>
        <td>${s.long != null ? s.long : '–'}</td>
        <td>${[s.fwN && `${pct(s.fwHit, s.fwN)}% fairways<small class="muted"><br>${s.fwN} tee shot${s.fwN === 1 ? '' : 's'}${s.miss ? ', misses ' + s.miss : ''}</small>`, s.appr && `${pct(s.gir, s.appr)}% greens<small class="muted"><br>${s.appr} approach${s.appr === 1 ? '' : 'es'}</small>`].filter(Boolean).join('<br>') || '–'}</td></tr>`).join('')}
      </tbody></table>
      <p class="note">Avg and Long come from shots you measured with Mark ball (the range under Avg is your middle half once you have 4 or more). Fairway and green percentages come from the clubs you picked.</p></div>`;
  }

  /* ---------- Share card ---------- */
  // Draws a 1080×1350 round summary on a canvas, for texting to friends.
  function shareCanvas(r) {
    const st = stats(r.holes), W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d'), F = (w, px) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`;
    const rr = (X, Y, w, h, rad, fill) => { x.beginPath(); x.roundRect ? x.roundRect(X, Y, w, h, rad) : x.rect(X, Y, w, h); x.fillStyle = fill; x.fill(); };
    x.fillStyle = '#183d2b'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#24603f'; x.beginPath(); x.ellipse(W - 80, 120, 360, 260, 0, 0, Math.PI * 2); x.fill();
    x.textBaseline = 'alphabetic'; x.fillStyle = '#a9cbab'; x.font = F(800, 30);
    x.fillText('CENTER  |  LINE  SPORTS', 72, 104); x.fillStyle = '#fff'; x.font = F(700, 40); x.fillText('Golf Stats', 72, 152);
    // course and date
    x.font = F(700, 56); let name = r.course.name; while (x.measureText(name).width > 640 && name.length > 4) name = name.slice(0, -2);
    if (name !== r.course.name) name = name.trim() + '…';
    x.fillText(name, 72, 270);
    x.font = F(500, 38); x.fillStyle = '#cfe2d2'; x.textAlign = 'right'; x.fillText(numDate(r.date), W - 72, 270); x.textAlign = 'left';
    if (r.course.tees) x.fillText(r.course.tees + ' tees', 72, 322);
    // score
    x.fillStyle = '#fff'; x.font = F(800, 250); const sc = String(st.n ? st.strokes : '–'); x.fillText(sc, 64, 580);
    const sx = 64 + x.measureText(sc).width + 40;
    x.font = F(800, 54); const tp = st.n ? sgn(st.toPar) : ''; const tw = x.measureText(tp).width + 36;
    rr(sx, 380, tw, 76, 14, st.toPar < 0 ? '#c8102e' : '#fff'); x.fillStyle = st.toPar < 0 ? '#fff' : '#183d2b'; x.fillText(tp, sx + 18, 438);
    x.fillStyle = '#cfe2d2'; x.font = F(700, 42); x.fillText(st.n === r.holes.length ? r.holes.length + ' holes' : 'Thru ' + st.n, sx, 520);
    const bird = st.dist.birdie + st.dist.eagle;
    if (bird) { x.fillText(bird + ' birdie' + (bird === 1 ? '' : 's') + (st.dist.eagle ? ' or better' : ''), sx, 576); }
    // tiles
    const tiles = [[st.fwN ? pct(st.fwHit, st.fwN) + '%' : '–', 'FWY'], [st.n ? pct(st.gir, st.n) + '%' : '–', 'GIR'], [st.scrN ? pct(st.scrY, st.scrN) + '%' : '–', 'UP&DN'], [st.n ? String(st.putts) : '–', 'PUTTS']];
    const tW = (W - 144 - 3 * 24) / 4;
    tiles.forEach(([v, k], i) => { const X = 72 + i * (tW + 24); rr(X, 640, tW, 190, 24, '#24603f');
      x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = F(800, 72); x.fillText(v, X + tW / 2, 742); x.fillStyle = '#cfe2d2'; x.font = F(600, 32); x.fillText(k, X + tW / 2, 796); x.textAlign = 'left'; });
    // hole by hole
    const rows = r.holes.length > 9 ? [r.holes.slice(0, 9), r.holes.slice(9)] : [r.holes];
    const cw = (W - 144) / 9;
    rows.forEach((hs, ri) => { const Y = 900 + ri * 150;
      hs.forEach((h, i) => { const cx = 72 + cw * i + cw / 2; x.textAlign = 'center';
        x.fillStyle = '#a9cbab'; x.font = F(600, 26); x.fillText(String(h.n), cx, Y);
        if (!h.done) { x.fillStyle = '#5b7264'; x.font = F(700, 40); x.fillText('·', cx, Y + 70); return; }
        const d = h.strokes - h.par; x.strokeStyle = d < 0 ? '#ff9aa8' : '#a9cbab'; x.lineWidth = 4;
        if (d <= -1) { x.beginPath(); x.arc(cx, Y + 56, 30, 0, Math.PI * 2); x.stroke(); if (d <= -2) { x.beginPath(); x.arc(cx, Y + 56, 38, 0, Math.PI * 2); x.stroke(); } }
        if (d === 1) x.strokeRect(cx - 29, Y + 27, 58, 58);
        if (d >= 2) { x.fillStyle = '#2f7a50'; x.fillRect(cx - 29, Y + 27, 58, 58); }
        x.fillStyle = '#fff'; x.font = F(800, 40); x.fillText(String(h.strokes), cx, Y + 70); });
      x.textAlign = 'left'; });
    // goals and footer
    const gr = goalResults(st);
    if (gr.length) { let gx = 72; x.font = F(700, 30);
      gr.slice(0, 3).forEach(g => { const t = (g.met ? '✓ ' : '✗ ') + g.label, w = x.measureText(t).width + 40; if (gx + w > W - 72) return;
        rr(gx, 1188, w, 58, 29, g.met ? '#2f7a50' : '#3a5546'); x.fillStyle = '#fff'; x.fillText(t, gx + 20, 1228); gx += w + 14; }); }
    x.fillStyle = '#86ad8b'; x.font = F(600, 30); x.fillText('apexfoundryworks.com/golf', 72, H - 50);
    return c;
  }
  let shareFile = null;
  function shareSheet(r) {
    const c = shareCanvas(r), url = c.toDataURL('image/png');
    shareFile = null;
    c.toBlob(b => { if (b) shareFile = new File([b], `golf-${r.date}.png`, { type: 'image/png' }); }, 'image/png');
    const canShare = !!(navigator.share && navigator.canShare);
    sheet(`<h2>Share your round</h2>
      <img class="sharepreview" src="${url}" alt="Round summary image: ${esc(r.course.name)}, ${stats(r.holes).strokes}">
      <p class="note">On iPhone or iPad you can also press and hold the picture to save or share it.</p>
      <div class="row end"><button class="btn" data-act="close">Close</button>
      ${canShare ? '<button class="btn" data-act="saveShare">Save image</button><button class="btn pri" data-act="doShare">Share…</button>' : '<button class="btn pri" data-act="saveShare">Save image</button>'}</div>`);
    $('#sheet').dataset.url = url; $('#sheet').dataset.name = `golf-${r.date}.png`;
  }

  /* ---------- Email round ----------
     A one-page PDF (roundpdf.js) handed to the share menu, where the player picks Mail. A web page can't put a file in
     an email itself, so browsers that can't share files (Firefox) get Save PDF and a mailto: draft without it. */
  const EM_WHAT = [['both', 'Scorecard and stats'], ['card', 'Scorecard only'], ['stats', 'Stats only']];
  let em = null; // the open sheet: { r, what, can, file }
  const emTitle = r => { const st = stats(r.holes); return `${r.course.name}, ${fmtDate(r.date)}: ${st.strokes}${st.n < r.holes.length ? ' thru ' + st.n : ''}`; };
  function emLines(r, what) {
    const st = stats(r.holes), b = st.dist.birdie + st.dist.eagle, out = [r.course.tees && r.course.tees + ' tees', `Score: ${st.strokes} (${sgn(st.toPar)})${st.n < r.holes.length ? ', thru ' + st.n : ''}`];
    if (what !== 'card') out.push(st.fwN && `Fairways: ${st.fwHit} of ${st.fwN}`, `Greens: ${st.gir} of ${st.n}`, `Putts: ${st.putts}`, `Birdies or better: ${b}`, `Penalties: ${st.pen}`);
    return out.filter(Boolean);
  }
  function emData(r, what) {
    const yds = r.holes.reduce((a, h) => a + (h.yards || 0), 0), ps = (r.players || []).map((p, i) => p && p.name ? i : -1).filter(i => i >= 0);
    return { course: r.course.name, date: fmtDate(r.date), player: (settings.name || '').trim(), tee: r.course.tees || '', teeColors: String(r.course.tees || '').split('/').slice(0, 2).map(teeColor),
      sub: [fmtDate(r.date), yds && yds.toLocaleString() + ' yds', r.course.rating && 'Rating ' + r.course.rating, r.course.slope && 'Slope ' + r.course.slope].filter(Boolean).join(' · '),
      fin: !!r.finished, others: ps.map(i => r.players[i].name), st: stats(r.holes), parts: { card: what !== 'stats', stats: what !== 'card' },
      holes: r.holes.map(h => ({ n: h.n, par: h.par, yards: h.yards, hcp: h.hcp, done: h.done, strokes: h.strokes, putts: h.putts, fw: h.fw, gir: !!h.done && girOf(h), ps: ps.map(i => scoreOf(h, i + 1)) })) };
  }
  const emCanShare = () => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); } catch (e) { return false; } };
  // Everything is ready before the tap: iOS only opens the share menu straight from it.
  function emDraw() {
    const d = emData(em.r, em.what), name = `golf-${em.r.date}.pdf`;
    em.file = new File([GolfPdf.pdf(d)], name, { type: 'application/pdf' });
    const c = $('#emPage'); GolfPdf.draw(c, d); c.setAttribute('aria-label', 'Preview of the PDF: ' + EM_WHAT.find(w => w[0] === em.what)[1].toLowerCase());
    $('#emText').innerHTML = `<b>${esc(emTitle(em.r))}</b>${emLines(em.r, em.what).map(t => `<span>${esc(t)}</span>`).join('')}<em>📎 ${name}</em>`;
  }
  function emailSheet(r) {
    if (!stats(r.holes).n) { toast('Enter a score first, then email the round.'); return; }
    const can = emCanShare();
    sheet(`<h2>Email this round</h2>
      <div class="label" id="emL" style="margin-top:0">What to send</div>
      <div class="emwhat" role="radiogroup" aria-labelledby="emL">${EM_WHAT.map(([k, n]) => `<label><input type="radio" name="emWhat" value="${k}"${k === 'both' ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <div class="label">What they get</div>
      <div class="empv"><canvas id="emPage" role="img"></canvas><div id="emText"></div></div>
      <p class="note">${can ? 'Next, pick <b>Mail</b> and choose who gets it. Nothing goes out until you send it. Using Gmail in your browser? Save the PDF and attach it there.' : 'This browser can\'t attach the PDF for you. Tap <b>Save PDF</b>, then <b>Open email</b>, and attach the file you saved.'}</p>
      <div class="row end emfoot"><button class="btn" data-act="close">Cancel</button><button class="btn" data-act="emSave">Save PDF</button><button class="btn pri" data-act="emSend">${can ? 'Email…' : 'Open email'}</button></div>`);
    em = { r, what: 'both', can }; emDraw();
    $('#sheet').addEventListener('change', e => { if (e.target.name === 'emWhat') { em.what = e.target.value; emDraw(); } });
  }
  function emSend() {
    const title = emTitle(em.r), text = emLines(em.r, em.what).join('\n');
    if (!em.can) { location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`; return; }
    navigator.share({ files: [em.file], title, text }).catch(e => { if (!e || e.name !== 'AbortError') toast('The share menu didn\'t open. Use Save PDF and attach it to an email.'); });
  }
  function emSave() { const a = document.createElement('a'), u = URL.createObjectURL(em.file); a.href = u; a.download = em.file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); }

  /* ---------- Round summary / scorecard ---------- */
  function summaryCard(r, live) {
    const st = stats(r.holes);
    const all = st.n === r.holes.length;
    const title = !st.n ? 'No holes yet' : all ? (r.finished ? 'Final · ' : '') + r.holes.length + ' holes' : 'Through ' + st.n + ' hole' + (st.n === 1 ? '' : 's');
    const fw = st.fwN ? st.fwHit / st.fwN : 0, gir = st.n ? st.gir / st.n : 0;
    const first9 = r.holes.slice(0, 9), back9 = r.holes.slice(9);
    const mini = hs => `<div class="minigrid">${hs.map(h => `<span class="n">${h.n}</span>`).join('')}${hs.map(h => h.done
      ? `<button data-act="openHole" data-r="${r.id}" data-i="${r.holes.indexOf(h)}" aria-label="Hole ${h.n}: ${h.strokes}"><span class="sv ${svClass(h.strokes - h.par)}" style="min-width:24px;height:24px">${h.strokes}</span></button>`
      : `<span class="muted">·</span>`).join('')}</div>`;
    return `<div class="eyebrow">Round summary</div>
      <h1>${title}</h1>
      <div class="scorebox"><div class="eyebrow">Your score</div><b>${st.n ? st.strokes : '–'}<small>${st.n ? '(' + sgn(st.toPar) + ')' : ''}</small></b></div>
      <div class="statline">Fairways hit <b>${st.fwHit} / ${st.fwN}${st.fwN ? ' <small>· ' + pct(st.fwHit, st.fwN) + '%</small>' : ''}</b></div><div class="bar"><i style="width:${fw * 100}%"></i></div>
      <div class="statline">GIR <b>${st.gir} / ${st.n}${st.n ? ' <small>· ' + pct(st.gir, st.n) + '%</small>' : ''}</b></div><div class="bar"><i style="width:${gir * 100}%"></i></div>
      <div class="statline">Putts <b>${st.putts} <small>· ${st.n ? (st.putts / st.n).toFixed(1) : '0.0'} / hole</small></b></div>
      ${live ? '' : `<div class="statline">Putts per GIR <b>${st.gir ? (st.puttsGir / st.gir).toFixed(2) : '–'}</b></div>
      <div class="statline">Scrambling <b>${st.scrN ? st.scrY + ' / ' + st.scrN + ' <small>· ' + pct(st.scrY, st.scrN) + '%</small>' : '–'}</b></div>
      <div class="statline">Sand saves <b>${st.sandN ? st.sandY + ' / ' + st.sandN : '–'}</b></div>
      <div class="statline">Penalties <b>${st.pen}</b></div>
      <div class="statline">3-putts <b>${st.three}</b></div>`}
      <div class="statline" style="margin-top:20px">Hole-by-hole</div>
      ${mini(first9)}${back9.length ? mini(back9) : ''}
      <p class="note">Tap any hole to review or edit it.</p>`;
  }
  /* ---------- Scorecard: three styles, picked in Settings (settings.card) ----------
     classic: a printed clubhouse card, nines across.  list: one row per hole, top to bottom.
     picture: a tile per hole with a little fairway, green and putt dots.
     While a round is open the card shows scores only; fairway, GIR and putts fill in once
     it is finished. */
  const CARD_STYLES = [['classic', 'Classic'], ['list', 'Hole by hole'], ['picture', 'Picture']];
  const cardStyle = () => (CARD_STYLES.some(s => s[0] === settings.card) ? settings.card : 'classic');
  const TEE_COLORS = { black: '#1d1d1d', blue: '#2c5f8a', gold: '#c9a227', copper: '#b87333', white: '#ffffff', red: '#b3261e', silver: '#b8bec4', bronze: '#8c6239', green: '#2f7a50', yellow: '#e2c541', orange: '#d9822b', purple: '#6b4a8e', tan: '#c8ad7f', teal: '#2a8c8c', rust: '#a4502a', cabernet: '#6d1f33' };
  const teeColor = t => TEE_COLORS[String(t || '').trim().toLowerCase()] || '#c9cfc9';
  // The same color as a background, half and half for combo tees such as Blue/White.
  const teeFill = t => { const p = String(t || '').split('/'); return p.length === 2 ? `linear-gradient(90deg,${teeColor(p[0])} 50%,${teeColor(p[1])} 50%)` : teeColor(t); };
  // A small fairway with a ball where the tee shot finished: center (hit), left, right or short.
  function fwIcon(f, s = 24) {
    const hit = f === 'hit', bx = { hit: 11, left: 3.2, right: 18.8, short: 11 }[f], by = { hit: 8, left: 9, right: 9, short: 19.5 }[f];
    return `<svg class="fwi" width="${s}" height="${s}" viewBox="0 0 22 22" role="img" aria-label="Fairway ${hit ? 'hit' : 'missed ' + f}"><path d="M7 21C6.5 14 7.5 7 8.5 1.5h5C14.5 7 15.5 14 15 21Z" fill="${hit ? '#9cc79f' : '#d7e6d8'}"/><circle cx="11" cy="3.4" r="1.6" fill="#24603f" opacity=".55"/><circle cx="${bx}" cy="${by}" r="2.6" fill="${hit ? '#fff' : '#c0392b'}" stroke="${hit ? '#24603f' : '#fff'}" stroke-width="1.2"/></svg>`;
  }
  // A green with a flag: filled when the green was hit in regulation.
  const greenIcon = (g, s = 16) => `<svg class="gri" width="${s}" height="${s}" viewBox="0 0 18 18" role="img" aria-label="Green in regulation: ${g ? 'yes' : 'no'}"><ellipse cx="9" cy="11" rx="7.5" ry="5.5" fill="${g ? '#2f7a50' : 'none'}" stroke="${g ? '#2f7a50' : '#c5d0c8'}" stroke-width="1.4"/><path d="M9 11V1.5l5 2.2-5 2.2" fill="${g ? '#b3261e' : 'none'}" stroke="${g ? '#183d2b' : '#c5d0c8'}" stroke-width="1.2"/></svg>`;
  function scorecard(r) {
    const fin = !!r.finished, style = cardStyle();
    const parts = r.holes.length > 9 ? [r.holes.slice(0, 9), r.holes.slice(9)] : [r.holes];
    const names = r.holes.length > 9 ? ['Out', 'In'] : [r.holes[0] && r.holes[0].n === 10 ? 'In' : 'Out'];
    const sum = (hs, f) => hs.reduce((a, h) => a + (f(h) || 0), 0);
    const doneSum = (hs, f) => hs.some(h => h.done) ? sum(hs.filter(h => h.done), f) : '';
    const fwTot = hs => { const s = stats(hs); return s.fwN ? s.fwHit + '/' + s.fwN : ''; };
    const girTot = hs => { const s = stats(hs); return s.n ? s.gir + '/' + s.n : ''; };
    const hasY = r.holes.some(h => h.yards), hasH = r.holes.some(h => h.hcp);
    const yds = sum(r.holes, h => h.yards), st = stats(r.holes), toPar = st.n ? sgn(st.strokes - st.par) : '';
    const mark = h => h.done ? `<span class="sv ${svClass(h.strokes - h.par)}">${h.strokes}</span>` : '<span class="sv none">–</span>';
    const tap = (h, inner) => `<button data-act="openHole" data-r="${r.id}" data-i="${r.holes.indexOf(h)}" aria-label="Hole ${h.n}${h.done ? ': ' + h.strokes + ', ' + holeName(h.strokes - h.par) : ', not played'}">${inner}</button>`;
    const tee = r.course.tees ? `<span class="teechip"><i style="background:${teeColor(r.course.tees)}"></i>${esc(r.course.tees)}</span>` : '';
    const sub = [fmtDate(r.date), yds && yds.toLocaleString() + ' yds', r.course.rating && 'Rating ' + r.course.rating, r.course.slope && 'Slope ' + r.course.slope].filter(Boolean).join(' · ');
    const pend = fin ? '' : '<div class="scpend noprint">Fairway, GIR and putts fill in when you tap <b>Finish round</b>.</div>';
    const totbar = `<div class="sctot"><div><b>${st.n ? st.strokes : '–'}</b><span>${fin || st.n === r.holes.length ? 'Total' : st.n ? 'Thru ' + st.n : 'Score'}</span></div><div><b>${toPar || '–'}</b><span>To par</span></div><div><b>${fin && st.fwN ? st.fwHit + '/' + st.fwN : '–'}</b><span>Fairways</span></div><div><b>${fin && st.n ? st.gir + '/' + st.n : '–'}</b><span>GIR</span></div><div><b>${fin && st.n ? st.putts : '–'}</b><span>Putts</span></div></div>`;
    const marks = '<span><span class="sv birdie">3</span>Birdie</span><span><span class="sv eagle">2</span>Eagle or better</span><span><span class="sv bogey">5</span>Bogey</span><span><span class="sv dbl">6</span>Double+</span>';
    const fwLegend = `<span class="ico">${fwIcon('hit', 18)}hit ${fwIcon('left', 18)}left ${fwIcon('right', 18)}right ${fwIcon('short', 18)}short</span>`;
    // Playing partners' scores, for the styles that have no room for extra rows.
    const partners = () => !hasGroup(r) ? '' : `<div class="scpart"><div class="nl">Group</div>${parts.map((hs, pi) => `<table class="sc scmini"><thead><tr><th>Hole</th>${hs.map(h => `<th>${h.n}</th>`).join('')}<th class="tot">${names[pi]}</th></tr></thead><tbody>
      <tr><td>${esc(myName())}</td>${hs.map(h => `<td>${h.done ? `<span class="sv ${svClass(h.strokes - h.par)}">${h.strokes}</span>` : ''}</td>`).join('')}<td class="tot">${doneSum(hs, h => h.strokes)}</td></tr>
      ${others(r).map((p, k) => `<tr class="pscrow"><td>${esc(p.name)}</td>${hs.map(h => `<td>${h.done ? `<span class="sv ${svClass(scoreOf(h, k + 1) - h.par)}">${scoreOf(h, k + 1)}</span>` : ''}</td>`).join('')}<td class="tot">${doneSum(hs, h => scoreOf(h, k + 1))}</td></tr>`).join('')}</tbody></table>`).join('')}</div>`;
    const head = `<div class="schead"><div style="min-width:0"><small>Scorecard</small><b>${esc(r.course.name)}</b><span>${sub}</span></div>${tee}</div>`;

    if (style === 'list') {
      const cols = `<tr><th>#</th><th>Par</th>${hasY ? '<th>Yds</th>' : ''}${hasH ? '<th>Hcp</th>' : ''}<th>Score</th><th>Fwy</th><th>GIR</th><th>Putts</th></tr>`;
      const blank = '<span class="wr"></span>';
      const rows = (hs, lab) => hs.map(h => `<tr><td class="n"><span>${h.n}</span></td><td class="p">${h.par}</td>${hasY ? `<td class="y">${h.yards || ''}</td>` : ''}${hasH ? `<td class="h">${h.hcp || ''}</td>` : ''}
        <td>${tap(h, mark(h))}</td>
        <td>${h.par < 4 ? '<span class="p3">par 3</span>' : fin && h.done ? (h.fw ? fwIcon(h.fw) : '<span class="muted">·</span>') : blank}</td>
        <td>${fin && h.done ? (girOf(h) ? '<span class="gd" aria-label="GIR yes"></span>' : '<span class="gn" aria-label="GIR no"></span>') : blank}</td>
        <td class="pu">${fin && h.done ? h.putts : blank}</td></tr>`).join('') +
        `<tr class="sub"><td>${lab}</td><td>${sum(hs, h => h.par)}</td>${hasY ? `<td class="y">${sum(hs, h => h.yards) || ''}</td>` : ''}${hasH ? '<td></td>' : ''}<td>${doneSum(hs, h => h.strokes)}</td><td class="sm">${fin ? fwTot(hs) : ''}</td><td class="sm">${fin ? girTot(hs) : ''}</td><td>${fin ? doneSum(hs, h => h.putts) : ''}</td></tr>`;
      const totRow = parts.length > 1 ? `<tr class="all"><td colspan="2">Total</td>${hasY ? `<td class="y">${yds || ''}</td>` : ''}${hasH ? '<td></td>' : ''}<td>${doneSum(r.holes, h => h.strokes)}</td><td class="sm">${fin ? fwTot(r.holes) : ''}</td><td class="sm">${fin ? girTot(r.holes) : ''}</td><td>${fin ? doneSum(r.holes, h => h.putts) : ''}</td></tr>` : '';
      return `<div class="scard scB">${head}${pend}<div class="scB-nines">${parts.map((hs, pi) => `<table class="scl">${cols}${rows(hs, names[pi])}${pi === parts.length - 1 ? totRow : ''}</table>`).join('')}</div>
        ${partners()}<div class="sclegend">${marks}${fwLegend}<span><span class="gd"></span>green in regulation</span></div></div>`;
    }

    if (style === 'picture') {
      return `<div class="scard scC">${head}${pend}${parts.map((hs, pi) => `<div class="nine"><div class="nl"><span>${r.holes.length > 9 ? (pi ? 'Back 9' : 'Front 9') : names[pi] === 'In' ? 'Back 9' : 'Front 9'}</span><span>Par ${sum(hs, h => h.par)}${hasY ? ' · ' + sum(hs, h => h.yards) + ' yds' : ''}</span></div>
        <div class="tiles">${hs.map(h => `<button class="tile ${h.done ? '' : 'empty'}" data-act="openHole" data-r="${r.id}" data-i="${r.holes.indexOf(h)}" aria-label="Hole ${h.n}${h.done ? ': ' + h.strokes + ', ' + holeName(h.strokes - h.par) : ', not played'}">
          <span class="hn">${h.n}</span><span class="py"><b>Par ${h.par}</b>${h.yards ? '<br>' + h.yards : ''}${h.hcp ? '<br>hcp ' + h.hcp : ''}</span><span class="scv">${mark(h)}</span>
          ${fin && h.done ? `${h.par >= 4 && h.fw ? fwIcon(h.fw) : '<span class="fwsp"></span>'}${greenIcon(girOf(h))}<span class="pt" aria-label="${h.putts} putt${h.putts === 1 ? '' : 's'}">${'<i></i>'.repeat(Math.min(h.putts, 5))}</span>` : ''}</button>`).join('')}</div>
        <div class="nt"><span>${names[pi]} <b>${doneSum(hs, h => h.strokes) || '–'}</b></span>${fin ? `<span>Fwy <b>${fwTot(hs) || '–'}</b> · GIR <b>${girTot(hs)}</b> · Putts <b>${doneSum(hs, h => h.putts)}</b></span>` : ''}</div></div>`).join('')}
        ${totbar}${partners()}<div class="sclegend"><span class="ico">Tee shot: ${fwIcon('hit', 18)}hit ${fwIcon('left', 18)}left ${fwIcon('right', 18)}right ${fwIcon('short', 18)}short</span><span class="ico">${greenIcon(true, 15)}green in regulation</span><span><span class="pt1"></span>one putt</span>${marks}</div></div>`;
    }

    // classic
    const row = (cls, lab, hs, pi, cell, tot, all) => `<tr class="${cls}"><td>${lab}</td>${hs.map(cell).join('')}<td class="tot">${tot}</td>${parts.length > 1 ? `<td class="tot all">${pi === parts.length - 1 ? all : ''}</td>` : ''}</tr>`;
    return `<div class="scard scA">${head}${parts.map((hs, pi) => { const last = pi === parts.length - 1 && parts.length > 1;
      return `<table class="sc scA-t ${last ? 'w2' : ''}"><thead><tr><th>Hole</th>${hs.map(h => `<th>${h.n}</th>`).join('')}<th class="tot">${names[pi]}</th>${parts.length > 1 ? `<th class="tot all">${last ? 'Tot' : ''}</th>` : ''}</tr></thead><tbody>
        ${hasY ? row('tee', `<i class="tsw" style="background:${teeColor(r.course.tees)}"></i>${r.course.tees ? esc(r.course.tees) : 'Yards'}`, hs, pi, h => `<td>${h.yards || ''}</td>`, sum(hs, h => h.yards) || '', yds || '') : ''}
        ${hasH ? row('hcp', 'Hcp', hs, pi, h => `<td>${h.hcp || ''}</td>`, '', '') : ''}
        ${row('par', 'Par', hs, pi, h => `<td>${h.par}</td>`, sum(hs, h => h.par), sum(r.holes, h => h.par))}
        ${row('score', hasGroup(r) ? esc(myName()) : 'Score', hs, pi, h => `<td>${tap(h, mark(h))}</td>`, doneSum(hs, h => h.strokes), doneSum(r.holes, h => h.strokes))}
        ${others(r).map((p, k) => row('pscrow', esc(p.name), hs, pi, h => `<td>${h.done ? `<span class="sv ${svClass(scoreOf(h, k + 1) - h.par)}">${scoreOf(h, k + 1)}</span>` : ''}</td>`, doneSum(hs, h => scoreOf(h, k + 1)), doneSum(r.holes, h => scoreOf(h, k + 1)))).join('')}
        ${row('ann', 'Fwy', hs, pi, h => `<td>${!fin || !h.done ? '' : h.par < 4 ? '<span class="na">–</span>' : !h.fw ? '<span class="muted">·</span>' : h.fw === 'hit' ? '<span class="fw hit" aria-label="fairway hit">✓</span>' : `<span class="fw miss" aria-label="missed ${h.fw}">${{ left: '←', right: '→', short: '↓' }[h.fw]}</span>`}</td>`, fin ? fwTot(hs) : '', fin ? fwTot(r.holes) : '')}
        ${row('ann', 'GIR', hs, pi, h => `<td>${fin && h.done ? (girOf(h) ? '<span class="gd" aria-label="yes"></span>' : '<span class="gn" aria-label="no"></span>') : ''}</td>`, fin ? girTot(hs).split('/')[0] : '', fin ? girTot(r.holes).split('/')[0] : '')}
        ${row('ann', 'Putts', hs, pi, h => `<td>${fin && h.done ? h.putts : ''}</td>`, fin ? doneSum(hs, h => h.putts) : '', fin ? doneSum(r.holes, h => h.putts) : '')}
      </tbody></table>`; }).join('<div class="gap"></div>')}
      ${totbar}${pend}<div class="sclegend">${marks}<span><b class="fw hit">✓</b> fairway hit · <b class="fw miss">← → ↓</b> missed left, right, short</span><span><span class="gd"></span>green in regulation</span></div>
      <div class="scsig"><span>Player: ${esc(myName() === 'You' ? '' : myName())}</span><span>Attest:</span></div></div>`;
  }
  /* ---------- Course scorecards (Scorecard tab) ----------
     Any course's card without starting a round: the shared list, your Google Sheet and courses added by hand.
     Shows alone before the first round, and under the round after that. */
  const sumOf = a => a.reduce((x, y) => x + (y || 0), 0), yd = n => n ? n.toLocaleString('en-US') : '';
  function cardCourses() {
    const all = listed(), ids = new Set(all.map(c => c.id));
    const mine = db.courses.filter(c => !c.sample && !(c.src && ids.has(c.src.id))).map(c => ({ id: 'my-' + c.id, local: c.id, name: c.name, city: '', state: '', holes: c.holes.length,
      par: c.holes.map(h => h.par), hcp: c.holes.map(h => h.hcp), tees: [{ name: c.tees || '', rating: c.rating, slope: c.slope, yards: c.holes.map(h => h.yards) }] }));
    return all.concat(mine).sort((a, b) => a.name.localeCompare(b.name));
  }
  const teeYards = t => t.yards ? sumOf(t.yards) : t.yds || 0;   // a course whose card isn't here yet only has the total
  const teeName = t => t.name || 'Tees', teeDot = t => `<i class="tdot" style="background:${teeFill(t.name)}" aria-hidden="true"></i>`;
  const ratingOf = t => t.rating && t.slope ? `${t.rating.toFixed(1)} / ${t.slope}` : t.rating ? t.rating.toFixed(1) : t.slope ? 'Slope ' + t.slope : '';
  const placeOf = c => [c.city, c.state].filter(Boolean).join(', ');
  // The course on the card: the one picked, or the first one of the state on screen.
  const ccCourse = all => { const st = cc.st || settings.courseState; return all.find(c => c.id === cc.id) || all.find(c => stOf(c) === st) || all[0]; };
  // The nines as tables, for the card on screen and the blank card. blanks: empty lines for players.
  function ccTables(c, tees, blanks = 0) {
    const two = c.par.length > 9, nines = two ? [[0, 9], [9, 18]] : [[0, 9]];
    const row = (cls, lab, v, i, tot) => `<tr class="${cls}"><th scope="row">${lab}</th>${v.slice(...nines[i]).map(x => `<td>${x || ''}</td>`).join('')}<td class="tot">${tot ? yd(sumOf(v.slice(...nines[i]))) : ''}</td>${two ? `<td class="tot all">${tot && i ? yd(sumOf(v)) : ''}</td>` : ''}</tr>`;
    const empty = Array(c.par.length).fill('');
    return nines.map(([from, to], i) => `<table class="sc"><thead><tr><th>Hole</th>${c.par.slice(from, to).map((_, k) => `<th scope="col">${from + k + 1}</th>`).join('')}<th class="tot">${i ? 'In' : two ? 'Out' : 'Total'}</th>${two ? `<th class="tot all">${i ? 'Tot' : ''}</th>` : ''}</tr></thead><tbody>
      ${tees.map(t => row('tee', teeDot(t) + esc(teeName(t)).replace(/\//g, '/<wbr>'), t.yards || [], i, true)).join('')}
      ${c.hcp.some(Boolean) ? row('hcp', 'Hcp', c.hcp, i, false) : ''}${row('par', 'Par', c.par, i, true)}
      ${Array.from({ length: blanks }, () => row('blank', '', empty, i, false)).join('')}</tbody></table>`).join('<div class="gap"></div>');
  }
  /* ---------- The course list (Scorecard tab and Find a course) ----------
     courseList() is Find a course and Start a round: state buttons, A to Z or Near me, starred and recently played courses
     on top, and a club with 27 holes as one row. The Scorecard tab has its own four views, see ccList(). pick.cc is the Scorecard tab, pick.fc is Find a course. The state picked for A to Z is
     kept (settings.courseState). Near me and a search start from every state, so a state picked earlier never hides
     what you look for. Stars are settings.favs: the clubs' keys, on this device like the other settings. */
  const pick = { cc: { near: false, st: { near: 'All', q: 'All' } }, fc: { near: true, all: false, st: { near: 'All', q: 'All' } } };
  const NEAR_FIRST = 20;      // Find a course shows this many near you, then a button for the rest, so Search online stays close
  const STATES = Object.fromEntries('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC Washington, DC|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'.split('|').map(x => [x.slice(0, 2), x.slice(3)]));
  // "Pole Creek (27 holes): Ranch + Ridge" is the card for two of a club's nines (see readSheet in courselist.js). With the
  // number of holes in the name, whatever follows is the nines: "Ranch / Ridge", or one nine such as "Ranch".
  const nineOf = c => { const m = /^(.+ \(\d+ holes\)): (.+)$/.exec(c.name) || /^(.+): (.+ \+ .+)$/.exec(c.name); return m ? { club: m[1].replace(/ \(\d+ holes\)$/, ''), nines: m[2] } : null; };
  const stOf = c => String(c.state || '').trim().toUpperCase();
  const keyOf = (name, c) => fold([name, c.city, stOf(c)].join('|'));
  // The courses as rows: { key, name, all: its courses, nines: true when it has more than one pair of nines }.
  function clubs(all) {
    const by = new Map(), out = [];
    for (const c of all) {
      const n = nineOf(c), key = keyOf(n ? n.club : c.name, c), had = n && by.get(key);
      if (had) had.all.push(c); else { const g = { key, name: n ? n.club : c.name, all: [c] }; if (n) by.set(key, g); out.push(g); }
    }
    for (const g of out) { g.nines = g.all.length > 1; if (!g.nines) g.name = g.all[0].name; }
    return out;
  }
  const favs = () => (Array.isArray(settings.favs) ? settings.favs : []);
  // A star put on one pair of nines, before the club became one row, counts for the club.
  const favKeys = g => [g.key, ...(g.nines ? g.all.map(c => keyOf(c.name, c)) : [])], isFav = (g, f = favs()) => favKeys(g).some(k => f.includes(k));
  // The last three courses played, by key.
  function recentKeys(gs) {
    const out = [], rs = db.rounds.filter(r => !r.sample).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.updated || 0) - (a.updated || 0));
    for (const r of rs) for (const id of courseIdsOf(r)) {
      const c = course(id), g = c && gs.find(x => x.all.some(y => y.local === c.id || c.src && y.id === c.src.id));
      if (g && !out.includes(g.key) && out.push(g.key) === 3) return out;
    }
    return out;
  }
  const starBtn = (g, on) => `<button class="clstar" data-act="fav" data-k="${esc(g.key)}" aria-pressed="${on}" aria-label="Star ${esc(g.name)}"><svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 3 1.1-6.1L3.2 9.6l6.1-.8z"/></svg></button>`;
  // w: 'fc' or 'sr' (Start a round, where big buttons above the list show the recent ones). row(g) gives what differs: { act, c, on, badges, open }. none: the text when nothing matches.
  function courseList(w, all, q, row, none) {
    const p = pick[w], words = fold(q).split(/\s+/).filter(Boolean), near = p.near && !!findPos && !findErr, mode = words.length ? 'q' : near ? 'near' : '';
    const every = clubs(all), states = [...new Set(every.map(g => stOf(g.all[0])).filter(Boolean))].sort();
    const hits = every.map(g => ({ ...g, hit: g.all.filter(c => { const h = fold([c.name, c.city, c.state].join(' ')); return words.every(x => h.includes(x)); }) })).filter(g => g.hit.length);
    let st = mode ? p.st[mode] : settings.courseState; if (!states.includes(st)) st = 'All';
    const inState = s => hits.filter(g => s === 'All' || stOf(g.all[0]) === s), rows = inState(st);
    const dist = new Map(rows.map(g => [g, findPos ? GC.miles(findPos, g.all[0]) : null])), far = g => dist.get(g) == null ? 1e9 : dist.get(g);
    rows.sort((a, b) => (near ? far(a) - far(b) : 0) || a.name.localeCompare(b.name));
    const ctl = `${states.length > 1 ? `<div class="clstates" role="group" aria-label="State">${['All', ...states].map(s => { const n = inState(s).length; return `<button data-act="listState" data-w="${w}" data-v="${esc(s)}" aria-pressed="${s === st}"${n ? '' : ' class="none"'}><b>${esc(s)}</b> ${n}</button>`; }).join('')}</div>` : ''}
      <div class="clsort" role="group" aria-label="Order"><button data-act="listNear" data-w="${w}" data-v="0" aria-pressed="${!p.near}">A to Z</button><button data-act="listNear" data-w="${w}" data-v="1" aria-pressed="${p.near}"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 11 21 3l-8 18-2-8z"/></svg>Near me</button></div>
      ${p.near && (findWait || findErr) ? `<p class="note findhead clnote">${esc(findWait ? 'Finding where you are…' : findErr)}</p>` : ''}`;
    const recent = w === 'sr' ? [] : recentKeys(every);
    const one = g => {
      const c = g.hit[0], r = row(g, c), fav = isFav(g), holes = (/\((\d+) holes\)/.exec(c.name) || [])[1];
      const size = g.nines ? (holes ? holes + ' holes' : g.all.length + ' pairs of nines') : (c.par.length === 9 ? '9 holes, par ' : 'Par ') + sumOf(c.par);
      return `<div class="clrow${r.on ? ' on' : ''}"><button class="clpick" data-act="${r.act}" data-c="${esc(r.c)}" ${r.attr}><b>${esc(g.name)}</b><span>${esc([placeOf(c), !mode && recent.includes(g.key) ? 'Played recently' : size].filter(Boolean).join(' · '))}</span></button>${r.badges || ''}${near && dist.get(g) != null ? `<span class="dist">${fmtMi(dist.get(g))}</span>` : ''}${starBtn(g, fav)}</div>${r.open || ''}`;
    };
    const box = (head, gs) => gs.length ? `<p class="clhead">${esc(head)}</p><div class="clbox">${gs.map(one).join('')}</div>` : '';
    if (!rows.length) return { ctl, body: none };
    if (mode === 'q') return { ctl, body: box(`${nCourses(rows.length)} found`, rows) };
    if (near) { const some = w === 'fc' && !p.all && rows.length > NEAR_FIRST + 5 ? rows.slice(0, NEAR_FIRST) : rows;
      return { ctl, body: box('Closest first', some) + (some === rows ? '' : `<button class="btn wide clmore" data-act="listMore">Show all ${rows.length}</button>`) }; }
    const pins = rows.filter(g => isFav(g)); recent.forEach(k => { const g = rows.find(x => x.key === k); if (g && !pins.includes(g)) pins.push(g); });
    return { ctl, body: box(w === 'sr' ? 'Favorites' : 'Favorites and recent', pins) + box(st === 'All' ? 'All courses' : STATES[st] || st, rows.filter(g => !pins.includes(g))) };
  }
  /* ---------- The Scorecard tab's four views ----------
     Radio buttons pick how the courses show: list, areas (golf areas, and a resort's courses on one row), map or table.
     settings.courseView keeps the pick on this device. The search, state, order, area and open course carry over. */
  const CC_VIEWS = [['list', 'List'], ['areas', 'Areas'], ['map', 'Map'], ['table', 'Table']];
  const ccView = () => CC_VIEWS.some(v => v[0] === settings.courseView) ? settings.courseView : 'areas';
  const ccViews = () => `<div class="ccviews noprint" role="radiogroup" aria-label="Show courses as"><span aria-hidden="true">Show courses as</span>${CC_VIEWS.map(([k, n]) => `<label><input type="radio" name="ccView" value="${k}"${k === ccView() ? ' checked' : ''}>${n}</label>`).join('')}</div>`;
  // A state's golf areas: [{ name, rest, lat, lon, gs: its rows }]. Kept until the state's courses change.
  const areaCache = {};
  function areasOf(st, gs) {
    const sig = gs.map(g => g.key).sort().join(), had = areaCache[st];
    const list = had && had.sig === sig ? had.list : GC.areas(gs.map(g => ({ key: g.key, city: g.all[0].city, lat: g.all[0].lat, lon: g.all[0].lon })), st);
    areaCache[st] = { sig, list }; const by = new Map(gs.map(g => [g.key, g]));
    return list.map(a => ({ ...a, gs: a.items.map(x => by.get(x.key)).sort((x, y) => x.name.localeCompare(y.name)) }));
  }
  const areaName = a => a.rest ? a.name : a.name + ' area';
  // What the list shows now: the courses that match, the state and the order.
  function ccRows(all) {
    const v = ccView(), p = pick.cc, words = fold(cc.q).split(/\s+/).filter(Boolean), near = p.near && v !== 'map' && !!findPos && !findErr, mode = words.length ? 'q' : near ? 'near' : '';
    const every = clubs(all), states = [...new Set(every.map(g => stOf(g.all[0])).filter(Boolean))].sort();
    const hits = every.map(g => ({ ...g, hit: g.all.filter(c => { const h = fold([c.name, c.city, c.state].join(' ')); return words.every(x => h.includes(x)); }) })).filter(g => g.hit.length);
    let st = mode ? p.st[mode] : settings.courseState; if (!states.includes(st)) st = 'All';
    const inState = s => hits.filter(g => s === 'All' || stOf(g.all[0]) === s), rows = inState(st);
    const dist = new Map(rows.map(g => [g, near ? GC.miles(findPos, g.all[0]) : null])), far = g => dist.get(g) == null ? 1e9 : dist.get(g);
    rows.sort((a, b) => (near ? far(a) - far(b) : 0) || a.name.localeCompare(b.name));
    return { v, near, mode, every, states, st, inState, rows, dist };
  }
  function ccCtl(x) {
    const p = pick.cc, pickBox = (id, label, opts, val) => `<select id="${id}" class="ccsel" aria-label="${label}">${opts.map(([k, n]) => `<option value="${esc(k)}"${k === val ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    const areas = x.v === 'table' && x.st !== 'All' && !x.mode ? areasOf(x.st, x.rows) : [];
    return `<div class="ccbarl">${x.states.length > 1 ? pickBox('ccState', 'State', ['All', ...x.states].map(s => [s, `${s === 'All' ? 'All states' : STATES[s] || s} (${x.inState(s).length})`]), x.st) : ''}
      ${x.v === 'table' ? (areas.length > 1 ? pickBox('ccArea', 'Area', [['', 'All areas'], ...areas.map(a => [a.name, `${a.name} (${a.gs.length})`])], cc.area || '') : '') + pickBox('ccHoles', 'Holes', [['', 'Any holes'], ['18', '18 holes'], ['9', '9 holes'], ['27', '27 or more']], cc.holes) : ''}
      ${x.v === 'map' ? '' : `<div class="clsort" role="group" aria-label="Order"><button data-act="listNear" data-w="cc" data-v="0" aria-pressed="${!p.near}">A to Z</button><button data-act="listNear" data-w="cc" data-v="1" aria-pressed="${p.near}">Near me</button></div>`}</div>
      ${p.near && x.v !== 'map' && (findWait || findErr) ? `<p class="note findhead clnote">${esc(findWait ? 'Finding where you are…' : findErr)}</p>` : ''}`;
  }
  function ccList(all) {
    const x = ccRows(all), cur = ccCourse(all), on = g => g.all.some(c => c.id === cur.id), ctl = ccCtl(x);
    const pickId = g => on(g) ? cur.id : g.hit[0].id, town = g => [g.all[0].city, x.st === 'All' ? g.all[0].state : ''].filter(Boolean).join(', ');
    const size = g => (/\((\d+ holes)\)/.exec(g.hit[0].name) || [])[1] || (g.all[0].par.length === 9 ? '9 holes' : '');
    const one = (g, tag) => `<div class="clrow ccone${on(g) ? ' on' : ''}"><button class="clpick" data-act="ccPick" data-c="${esc(pickId(g))}" aria-pressed="${on(g)}"><b>${esc(g.name)}</b><span>${esc(tag || [town(g), size(g)].filter(Boolean).join(' · '))}</span></button>${x.dist.get(g) != null ? `<span class="dist">${fmtMi(x.dist.get(g))}</span>` : ''}${starBtn(g, isFav(g))}</div>`;
    const box = (head, html) => html ? `${head ? `<p class="clhead">${esc(head)}</p>` : ''}<div class="clbox">${html}</div>` : '';
    if (!x.rows.length) return { ctl, body: `<p class="sub">No course matches “${esc(cc.q.trim())}”.</p>` };
    if (x.v === 'table') return { ctl, body: ccTable(x, on, pickId, town) };
    if (x.mode) return { ctl, body: box(x.mode === 'q' ? `${nCourses(x.rows.length)} found` : 'Closest first', x.rows.map(g => one(g)).join('')) };
    const recent = recentKeys(x.every), pins = x.rows.filter(g => isFav(g)); recent.forEach(k => { const g = x.rows.find(y => y.key === k); if (g && !pins.includes(g)) pins.push(g); });
    const top = box('Favorites and recent', pins.map(g => one(g, recent.includes(g.key) ? 'Played recently' : '')).join(''));
    if (x.v === 'list') return { ctl, body: top + box(x.st === 'All' ? 'All courses' : STATES[x.st] || x.st, x.rows.filter(g => !pins.includes(g)).map(g => one(g)).join('')) };
    // Areas and the map: pick a state first, then an area in it.
    const st = x.st === 'All' && x.states.length === 1 ? x.states[0] : x.st, loose = x.rows.filter(g => !stOf(g.all[0]));
    const head = (name, n, open, attr) => `<button class="ccarea" ${attr}><b>${esc(name)}</b><span>${n}</span><i aria-hidden="true">${open ? '▾' : '›'}</i></button>`;
    if (st === 'All') {
      const states = x.states.map(s => head(STATES[s] || s, x.inState(s).length, false, `data-act="listState" data-w="cc" data-v="${esc(s)}"`)).join('');
      return { ctl, body: (x.v === 'map' ? `<div class="ccmap">${mapUS(x)}</div>` : top) + box('Pick a state', states) + box('Other courses', loose.map(g => one(g)).join('')) };
    }
    const areas = areasOf(st, x.rows.filter(g => stOf(g.all[0]) === st)), inArea = a => resorts(a.gs, one, on, pickId);
    if (x.v === 'map') {
      const a = areas.find(y => y.name === cc.area) || areas[0];
      return { ctl, body: `<div class="ccmap">${mapState(st, areas, a)}</div>` + box(`${areaName(a)} · ${nCourses(a.gs.length)}`, inArea(a)) };
    }
    const shown = areas.length > 1 ? areas.map(a => { const open = cc.area === a.name; return head(areaName(a), a.gs.length, open, `data-act="ccArea" data-v="${esc(a.name)}" aria-expanded="${open}"`) + (open ? inArea(a) : ''); }).join('') : inArea(areas[0]);
    return { ctl, body: top + box((STATES[st] || st) + (areas.length > 1 ? ' by area' : ''), shown) + (x.st === 'All' ? box('Other courses', loose.map(g => one(g)).join('')) : '') };
  }
  // "Angel Park – Mountain" and "Angel Park – Palm" share a row, with a button for each course.
  function resorts(gs, one, on, pickId) {
    const by = new Map(), cut = g => { const i = g.name.indexOf(' – '); return i > 0 ? [g.name.slice(0, i), g.name.slice(i + 3)] : [g.name, '']; };
    gs.forEach(g => { const k = cut(g)[0]; by.set(k, [...(by.get(k) || []), g]); });
    return [...by].map(([k, v]) => v.length < 2 ? one(v[0]) : `<div class="ccres"><div><b>${esc(k)}</b><span>${nCourses(v.length)}</span></div><div>${v.map(g => `<button data-act="ccPick" data-c="${esc(pickId(g))}" aria-pressed="${on(g)}" aria-label="${esc(g.name)}">${isFav(g) ? '<i aria-hidden="true">★</i>' : ''}${esc(cut(g)[1] || 'Main course')}</button>`).join('')}</div></div>`).join('');
  }
  // The table: one line per club, with the numbers of its longest tees. cc.sort: { k: column, d: 1 or -1 }, or null for A to Z / Near me.
  const CC_COLS = [['name', 'Course'], ['town', 'Town'], ['area', 'Area'], ['par', 'Par'], ['yards', 'Yards'], ['rating', 'Rating'], ['slope', 'Slope']];
  function ccTable(x, on, pickId, town) {
    const area = new Map(), all = x.st === 'All' ? x.states : [x.st];
    all.forEach(s => areasOf(s, x.every.filter(g => stOf(g.all[0]) === s)).forEach(a => { if (!a.rest) a.gs.forEach(g => area.set(g.key, a.name)); else a.gs.forEach(g => area.set(g.key, '')); }));
    let rows = x.rows.map(g => { const c = g.hit[0], t = c.tees.reduce((a, b) => teeYards(b) > teeYards(a) ? b : a, c.tees[0] || {}), m = /\((\d+) holes\)/.exec(c.name);
      return { g, c, holes: m ? +m[1] : c.par.length, name: g.name, town: town(g), area: area.get(g.key) || '', par: sumOf(c.par), yards: teeYards(t), rating: t.rating || 0, slope: t.slope || 0 }; });
    if (cc.area && x.st !== 'All' && !x.mode) { const has = rows.filter(r => (r.area || 'Everywhere else') === cc.area); if (has.length) rows = has; }
    if (cc.holes) rows = rows.filter(r => cc.holes === '27' ? r.holes >= 27 : r.holes === +cc.holes);
    const s = cc.sort; if (s) rows.sort((a, b) => !a[s.k] - !b[s.k] || (typeof a[s.k] === 'string' ? a[s.k].localeCompare(b[s.k]) : a[s.k] - b[s.k]) * s.d || a.name.localeCompare(b.name));
    if (!rows.length) return '<p class="sub">No courses with that many holes here.</p>';
    const by = s || (x.near ? null : { k: 'name', d: 1 }), num = v => v ? yd(v) : '–';
    return `<div class="clbox"><table class="cctable"><thead><tr>${CC_COLS.map(([k, n]) => `<th scope="col" class="c-${k}" aria-sort="${by && by.k === k ? (by.d > 0 ? 'ascending' : 'descending') : 'none'}"><button data-act="ccSort" data-v="${k}">${n}${by && by.k === k ? (by.d > 0 ? ' ▴' : ' ▾') : ''}</button></th>`).join('')}<th scope="col" class="c-tees">Tees</th><th scope="col" class="c-star"><span class="sr">Star</span></th></tr></thead><tbody>
      ${rows.map(r => `<tr data-act="ccPick" data-c="${esc(pickId(r.g))}" class="${on(r.g) ? 'on' : ''}"><td class="c-name"><button data-act="ccPick" data-c="${esc(pickId(r.g))}">${esc(r.name)}</button></td><td class="c-town">${esc(r.town)}${x.dist.get(r.g) != null ? ` <span class="dist">${fmtMi(x.dist.get(r.g))}</span>` : ''}</td><td class="c-area">${esc(r.area)}</td><td class="c-par">${r.par}</td><td class="c-yards">${num(r.yards)}</td><td class="c-rating">${r.rating ? r.rating.toFixed(1) : '–'}</td><td class="c-slope">${r.slope || '–'}</td><td class="c-tees">${r.c.tees.map(teeDot).join('')}</td><td class="c-star">${starBtn(r.g, isFav(r.g))}</td></tr>`).join('')}</tbody></table></div>
      <p class="note cctnote">${nCourses(rows.length)}. Yards, rating and slope are from the longest tees.</p>`;
  }
  /* The maps. Outlines come from states.js, and areas are drawn from the courses' own points, so they work with no signal. */
  function mapFit(rings, maxH) {
    const ys = rings.flatMap(r => r.filter((_, i) => i % 2)), xs = rings.flatMap(r => r.filter((_, i) => !(i % 2))), mm = a => a.reduce((m, v) => [Math.min(m[0], v), Math.max(m[1], v)], [1e9, -1e9]);
    const [x0, x1] = mm(xs), [y0, y1] = mm(ys), W = 360, pad = 20, sq = Math.cos((y0 + y1) / 2 / 100 * Math.PI / 180), k = Math.min((W - 2 * pad) / ((x1 - x0) * sq), (maxH - 2 * pad) / (y1 - y0)), H = Math.round(Math.max(150, (y1 - y0) * k + 2 * pad));
    const ox = (W - (x1 - x0) * sq * k) / 2, oy = (H - (y1 - y0) * k) / 2, at = (lon, lat) => [ox + (lon * 100 - x0) * sq * k, oy + (y1 - lat * 100) * k];
    const d = rs => rs.map(r => { let p = ''; for (let i = 0; i < r.length; i += 2) p += (i ? 'L' : 'M') + at(r[i] / 100, r[i + 1] / 100).map(v => v.toFixed(1)).join(' '); return p + 'Z'; }).join('');
    return { W, H, at, d };
  }
  function mapState(st, areas, sel) {
    const rings = (window.GolfStates || {})[st]; if (!rings) return '<p class="sub">There is no map for this state yet. Pick another view above.</p>';
    const m = mapFit(rings, 340), rest = areas.find(a => a.rest);
    const bs = areas.filter(a => !a.rest).map(a => { const [x, y] = m.at(a.lon, a.lat); return { a, x, y, r: 10 + Math.sqrt(a.gs.length) * 1.5 }; });
    const clamp = (v, r, max) => Math.max(r + 3, Math.min(max - r - 3, v));
    for (let n = 0; n < 60; n++) bs.forEach((p, i) => { bs.slice(i + 1).forEach(q => {     // areas close together move apart until both can be tapped
      let dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy); const need = p.r + q.r + 3; if (d >= need) return; if (!d) { dx = 1; d = 1; }
      const t = (need - d) / 2 / d; p.x -= dx * t; p.y -= dy * t; q.x += dx * t; q.y += dy * t; }); p.x = clamp(p.x, p.r, m.W); p.y = clamp(p.y, p.r, m.H); });
    // A name goes right, left, below or above its circle, where it covers nothing. Without room only the number shows.
    const used = bs.map(p => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]), hit = b => b[0] < 2 || b[2] > m.W - 2 || b[1] < 1 || b[3] > m.H - 1 || used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]);
    const onDot = b => dots.some(([x, y]) => x > b[0] - 5 && x < b[2] + 5 && y > b[1] - 5 && y < b[3] + 5);
    const label = p => { const w = p.a.name.length * 6.9 + 4, spots = [[p.x + p.r + 3, p.y - 7], [p.x - p.r - 3 - w, p.y - 7], [p.x - w / 2, p.y + p.r + 1], [p.x - w / 2, p.y - p.r - 15]]; for (const [i, [x, y]] of spots.concat(spots).entries()) { const b = [x, y, x + w, y + 14]; if (!hit(b) && (i > 3 || !onDot(b))) { used.push(b); return `<text class="lb" x="${(x + w / 2).toFixed(1)}" y="${(y + 11.5).toFixed(1)}">${esc(p.a.name)}</text>`; } } return ''; };
    const dots = rest ? rest.gs.filter(g => g.all[0].lat != null).map(g => m.at(g.all[0].lon, g.all[0].lat)) : [];
    const names = [...bs].sort((a, b) => (b.a === sel) - (a.a === sel)).map(label).join('');
    const tap = (a, inner) => `<g data-act="ccArea" data-v="${esc(a.name)}" role="button" tabindex="0" aria-label="${esc(areaName(a))}, ${nCourses(a.gs.length)}" aria-pressed="${a === sel}">${inner}</g>`;
    return `<svg viewBox="0 0 ${m.W} ${m.H}" role="group" aria-label="Map of ${esc(STATES[st] || st)}"><path class="st" d="${m.d(rings)}"/>${dots.length ? tap(rest, dots.map(d => d.map(v => v.toFixed(1))).map(([x, y]) => `<circle class="hit" cx="${x}" cy="${y}" r="13"/><circle class="dot" cx="${x}" cy="${y}" r="4.5"/>`).join('')) : ''}
      ${bs.map(p => tap(p.a, `<circle class="hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(20, p.r).toFixed(1)}"/><circle class="ar" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.r.toFixed(1)}"/><text class="n" x="${p.x.toFixed(1)}" y="${(p.y + 4.5).toFixed(1)}">${p.a.gs.length}</text>`)).join('')}${names}</svg>`;
  }
  function mapUS(x) {
    const S = window.GolfStates || {}, low = Object.keys(S).filter(s => s !== 'AK' && s !== 'HI'); if (!low.length) return '';
    const m = mapFit(low.flatMap(s => S[s]), 260), mid = s => {     // the middle of its biggest outline
      const r = S[s].reduce((a, b) => b.length > a.length ? b : a); let A = 0, X = 0, Y = 0;
      for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, c = r[i] * r[j + 1] - r[j] * r[i + 1]; A += c; X += (r[i] + r[j]) * c; Y += (r[i + 1] + r[j + 1]) * c; }
      return m.at(X / (3 * A) / 100, Y / (3 * A) / 100); };
    return `<svg viewBox="0 0 ${m.W} ${m.H}" role="group" aria-label="Map of the states">${low.filter(s => !x.states.includes(s)).map(s => `<path class="no" d="${m.d(S[s])}"/>`).join('')}
      ${low.filter(s => x.states.includes(s)).map(s => { const [a, b] = mid(s); return `<g data-act="listState" data-w="cc" data-v="${s}" role="button" tabindex="0" aria-label="${esc(STATES[s])}, ${nCourses(x.inState(s).length)}"><path class="yes" d="${m.d(S[s])}"/><text class="us" x="${a.toFixed(1)}" y="${(b + 3.5).toFixed(1)}">${s}</text></g>`; }).join('')}</svg>`;
  }
  function drawCcList(all = cardCourses()) { const l = ccList(all), top = $('#ccList').scrollTop; $('#ccCtl').innerHTML = l.ctl; $('#ccList').innerHTML = l.body; $('#ccList').scrollTop = top; }
  // A new state: the card follows it, unless its course is in that state.
  function ccState(v) {
    const p = pick.cc, near = p.near && ccView() !== 'map' && findPos && !findErr;
    if (cc.q.trim()) p.st.q = v; else if (near) p.st.near = v; else { settings.courseState = v; saveSettings(); }
    const c = cardCourses().find(x => x.id === cc.id); cc.st = v === 'All' ? null : v; cc.area = null;
    if (v === 'All') { if (!c) cc.id = null; } else if (!c || stOf(c) !== v) { cc.id = null; cc.tee = null; cc.hole = 0; }
  }
  // Both lists again after a tap in them, with the keyboard focus where it was.
  function drawLists() {
    const a = document.activeElement, d = a && a.dataset, at = d && d.act && a.closest('#ccCtl,#ccList,#fcList,#srList');
    if ($('#ccList')) drawCcList();
    drawOpen();
    const again = at && $$(`#${at.id} [data-act="${d.act}"]`).find(x => x.dataset.v === d.v && x.dataset.k === d.k && x.dataset.c === d.c); if (again) again.focus({ preventScroll: true });
  }
  /* ---------- Course layouts ----------
     Maps of the course and its holes, drawn by layouts.js from layouts/<course id>.json. index.json says which courses
     have one. A file is fetched the first time its course is opened; the service worker keeps it for the course. */
  const GL = window.GolfLayouts, lay = { idx: null, files: {} };
  const layRedraw = () => { if (view === 'summary' && $('#summary .cc') && cc.mode !== 'print') drawCc(); else if (view === 'play' && activeRound()) drawPlayMap(); };
  function layIndex() {
    if (!GL || lay.idx || !/^https?:$/.test(location.protocol)) return; lay.idx = {};
    fetch('layouts/index.json').then(r => r.ok ? r.json() : {}).then(x => { lay.idx = x || {}; layRedraw(); }).catch(() => { lay.idx = null; });
  }
  const layHas = id => !!GL && !!lay.idx && Object.hasOwn(lay.idx, id);
  // The course's map, or null while it loads, or false when it can't be had.
  function layOf(id) {
    if (!layHas(id)) return false;
    if (id in lay.files) return lay.files[id];
    lay.files[id] = null;
    fetch(`layouts/${encodeURIComponent(id)}.json`).then(r => r.ok ? r.json() : null).catch(() => null).then(L => {
      lay.files[id] = GL.good(L) ? L : false; layRedraw();
      if (!lay.files[id]) setTimeout(() => { delete lay.files[id]; }, 10000);   // no signal: another try later
    });
    return null;
  }
  const layColor = name => teeColor(String(name || '').split('/')[0]), layColors = tees => Object.fromEntries(tees.map(t => [t.name, layColor(t.name)]));
  // The tees to draw: the ones picked on the card, or the middle set.
  const layTee = c => c.tees.find(t => t.name === cc.tee) || c.tees[Math.floor(c.tees.length / 2)];
  const layCredit = L => `<p class="laycredit">${L.n === 'card' ? 'Hole numbers were worked out from the scorecard. ' : ''}${L.h ? 'Distances are estimates. ' : ''}Map shapes © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></p>`;
  // One hole with its yards. x: { name, n, par, hcp, yards, tee, tees, w, h }
  const layHole = (L, x) => `<div class="schead"><div><small>${esc(x.name)}</small><b>Hole ${x.n} · Par ${x.par}</b><span>${x.hcp ? 'Handicap ' + x.hcp : ''}</span></div>${x.yards ? `<div class="layyd"><b>${x.yards}</b><span>yards${x.tee ? ' · ' + esc(x.tee) : ''}</span></div>` : ''}</div>
    ${GL.hole(L, { w: x.w, h: x.h, n: x.n, par: x.par, tee: x.tee, colors: layColors(x.tees) })}
    ${x.par > 3 ? `<div class="laykey"><span><i></i>Yards left to the green</span>${GL.bunkers(L, L.h[x.n - 1], x.tee).length ? '<span><i class="bk"></i>Bunkers, yards from the tee</span>' : ''}</div>` : ''}${x.tee && !GL.ownTee(L, x.n, x.tee) ? `<p class="laynote">The map doesn't show the ${esc(x.tee)} tee on this hole.</p>` : ''}`;
  function layPage(c) {
    const L = layOf(c.id); if (!L) return `<p class="sub">${L === null ? 'Loading the map…' : 'The map didn\'t load. Check your connection, then open it again.'}</p>`;
    const wide = innerWidth >= 900, t = layTee(c), n = c.par.length, sel = L.h ? Math.min(n, cc.hole || (wide ? 1 : 0)) : 0;
    const map = `<div class="card laycard"><div class="schead"><div><small>Course layout</small><b>${esc(c.name)}</b><span>${esc([placeOf(c), n + ' holes', 'Par ' + sumOf(c.par)].filter(Boolean).join(' · '))}</span></div></div>
      ${GL.course(L, { w: wide ? 430 : 358, h: wide ? 560 : 452, tee: t && t.name, color: layColor(t && t.name), sel, name: c.name, act: 'layHole' })}<p class="laytip">${L.h ? 'Tap a hole to see it up close.' : 'This map shows the tees, fairways and greens, but not which hole is which.'}${L.m ? ' The club\'s other holes are on it too.' : ''}${L.p ? ' Some holes aren\'t complete on it yet.' : ''}</p></div>`;
    const to = (k, label) => `<button class="btn" data-act="layHole" data-n="${k}" aria-label="${k ? 'Hole ' + k : 'Whole course'}">${label}</button>`, prev = sel > 1 ? sel - 1 : n, next = sel < n ? sel + 1 : 1;
    const one = sel ? `<div class="card layhole">${layHole(L, { name: c.name, n: sel, par: c.par[sel - 1], hcp: c.hcp[sel - 1], yards: t && (t.yards || [])[sel - 1], tee: t && t.name, tees: c.tees, w: wide ? 330 : 358, h: wide ? 470 : 452 })}<div class="laynav">${to(prev, '‹ ' + prev)}${wide ? '' : to(0, 'Whole course')}${to(next, next + ' ›')}</div></div>` : '';
    const tees = L.h && c.tees.length > 1 ? `<div class="chips cctees" role="group" aria-label="Your tees">${c.tees.map(x => `<button data-act="ccTee" data-t="${esc(x.name)}" aria-pressed="${x === t}">${teeDot(x)}${esc(teeName(x))}</button>`).join('')}</div>` : '';
    return tees + (wide && one ? `<div class="laytwo">${map}${one}</div>` : one || map) + layCredit(L);
  }
  // The hole you're playing, as a strip above the score. Only when the round is on one course of the list with numbered holes.
  function playMap(r) {
    const c = course(r.courseId), id = c && c.src && c.src.id, h = r.holes[r.cur]; if (!id || !layHas(id) || !lay.idx[id]) return null;
    const L = layOf(id); return L && L.h && L.h[h.n - 1] ? { L, h, r, tees: (listed().find(x => x.id === id) || { tees: [{ name: r.course.tees || '' }] }).tees } : null;
  }
  function playMapHtml(r) {
    const x = playMap(r); return x ? `<button class="playmap" data-act="playMap" aria-label="Map of hole ${x.h.n}">${GL.hole(x.L, { w: 354, h: 104, n: x.h.n, par: x.h.par, tee: r.course.tees, colors: layColors(x.tees), side: true })}<span>Hole map ›</span></button>` : '';
  }
  function drawPlayMap() { const el = $('#playMap'), r = activeRound(); if (el && r) el.innerHTML = playMapHtml(r); }
  function playMapSheet() {
    const r = activeRound(), x = r && playMap(r); if (!x) return;
    sheet(`<div class="laysheet"><div class="layhole">${layHole(x.L, { name: r.course.name, n: x.h.n, par: x.h.par, hcp: x.h.hcp, yards: x.h.yards, tee: r.course.tees, tees: x.tees, w: 358, h: 452 })}</div>${layCredit(x.L)}<button class="btn pri wide" data-act="close">Back to the hole</button></div>`);
  }
  // Shown in place of a card that is still on its way, or that didn't load.
  const cardWait = c => c.failed ? `<p class="sub" role="status">This scorecard didn't load. Check your connection, then try again.</p><button class="btn" data-act="cardRetry" data-c="${esc(c.id)}">Try again</button>` : '<p class="sub" role="status">Loading the scorecard…</p>';
  function ccMain(c) {
    if (cc.open || innerWidth >= 900) wantCards([c]);
    const row = clubs(cardCourses()).find(g => g.all.some(x => x.id === c.id)), club = row && row.nines ? row : null;
    const has = layHas(c.id), mode = cc.mode === 'layout' && !has ? 'card' : cc.mode;
    const tee = c.tees.find(t => t.name === cc.tee) || (c.tees.length === 1 ? c.tees[0] : null), par = sumOf(c.par);
    const info = t => [sumOf(t.yards || []) && yd(sumOf(t.yards)) + ' yards', t.rating && 'Rating ' + t.rating.toFixed(1), t.slope && 'Slope ' + t.slope].filter(Boolean).join(' · ');
    const bar = `<div class="ccbar"><button class="btn small ccback" data-act="ccBack">‹ All courses</button><div class="chips" role="group" aria-label="Show">${[['card', 'Full card'], ...(has ? [['layout', 'Layout']] : []), ['compare', 'Compare tees']].map(([k, n]) => `<button data-act="ccMode" data-v="${k}" aria-pressed="${mode === k}">${n}</button>`).join('')}</div><div class="ccdo">${row ? starBtn(row, isFav(row)) : ''}<button class="btn small ccprintbtn" data-act="ccPrint"${c.slim ? ' disabled' : ''}>Print blank card</button></div></div>`;
    const foot = `<div class="ccfoot"><div>${tee ? `<b>${esc(teeName(tee))}${tee.name ? ' tees' : ''}, ${c.par.length} holes</b><span>${info(tee) || 'Par ' + par}</span>` : '<b>Ready to play?</b><span>Pick your tees above to start a round.</span>'}</div>${tee ? '<button class="btn pri" data-act="ccStart">Start a round</button>' : ''}</div>`;
    const nines = club ? `<div class="ccnines"><span class="label">Nines</span><div class="chips" role="group" aria-label="Nines">${club.all.map(x => `<button data-act="ccNines" data-c="${esc(x.id)}" aria-pressed="${x.id === c.id}">${esc(nineOf(x).nines)}</button>`).join('')}</div></div>` : '';
    if (c.slim) return bar + nines + `<div class="card"><h2>${esc(c.name)}</h2>${cardWait(c)}</div>`;
    if (mode === 'layout') return bar + nines + layPage(c) + foot;
    if (mode === 'compare') {
      const sum = t => sumOf(t.yards || []), max = Math.max(1, ...c.tees.map(sum)), two = c.par.length > 9;
      return bar + nines + `<div class="card cccmp"><h2>${esc(c.name)}</h2><table><thead><tr><th>Tees</th><th>Yards</th><th class="wide"></th>${two ? '<th class="wide">Front</th><th class="wide">Back</th>' : ''}<th>Rating</th><th>Slope</th></tr></thead><tbody>
        ${c.tees.map(t => `<tr data-act="ccTee" data-t="${esc(t.name)}" class="${t === tee ? 'on' : ''}"><td><button aria-pressed="${t === tee}">${teeDot(t)}<span>${esc(teeName(t)).replace(/\//g, '/<wbr>')}</span></button></td><td><b>${yd(sum(t)) || '–'}</b></td><td class="wide len"><i style="width:${100 * sum(t) / max}%"></i></td>${two ? `<td class="wide">${yd(sumOf((t.yards || []).slice(0, 9))) || '–'}</td><td class="wide">${yd(sumOf((t.yards || []).slice(9))) || '–'}</td>` : ''}<td>${t.rating ? t.rating.toFixed(1) : '–'}</td><td>${t.slope || '–'}</td></tr>`).join('')}</tbody></table>
        <p class="note">A higher rating and slope mean a harder course from those tees. Tap a row to pick it.</p></div>` + foot;
    }
    const rated = c.tees.filter(ratingOf);
    return bar + nines + (c.tees.length > 1 ? `<div class="chips cctees" role="group" aria-label="Your tees"><button data-act="ccTee" data-t="" data-all="1" aria-pressed="${!tee}">All tees</button>${c.tees.map(t => `<button data-act="ccTee" data-t="${esc(t.name)}" aria-pressed="${t === tee}">${teeDot(t)}${esc(teeName(t))}</button>`).join('')}</div>` : '') +
      `<div class="card sccard"><div class="scard scA"><div class="schead"><div style="min-width:0"><small>Course scorecard</small><b>${esc(c.name)}</b><span>${esc([placeOf(c), 'Par ' + par, tee ? info(tee) : c.tees.length + ' tees'].filter(Boolean).join(' · '))}</span></div>${tee && tee.name ? `<span class="teechip"><i style="background:${teeFill(tee.name)}"></i>${esc(tee.name)}</span>` : ''}</div>
      ${ccTables(c, tee ? [tee] : c.tees)}${!tee && rated.length ? `<div class="ccrate">${rated.map(t => `<div>${teeDot(t)}<b>${esc(teeName(t))}</b><span>${ratingOf(t)}</span></div>`).join('')}</div><p class="note">Rating / slope for each set of tees</p>` : '<div class="gap"></div>'}</div></div>` + foot;
  }
  function ccPrintPage(c) {
    const tees = c.tees.filter(t => cc.pTees.includes(t.name));
    return `<div class="noprint"><button class="btn small" data-act="ccMode" data-v="card">‹ Back to the card</button><h1 style="margin-top:12px">Print a blank card</h1><p class="sub">A paper backup to take to the course.</p></div>
      <div class="ccprint"><div class="card noprint"><span class="label" style="margin-top:0">Tees to print</span><div class="chips">${c.tees.map(t => `<button data-act="ccPTee" data-t="${esc(t.name)}" aria-pressed="${cc.pTees.includes(t.name)}">${teeDot(t)}${esc(teeName(t))}</button>`).join('')}</div>
        <span class="label">Lines for players</span><div class="chips">${[1, 2, 3, 4].map(n => `<button data-act="ccLines" data-v="${n}" aria-pressed="${cc.lines === n}">${n}</button>`).join('')}</div>
        <button class="btn pri wide" data-act="ccPrintNow" style="margin-top:22px">Print / PDF</button></div>
      <div class="paperbox"><div class="paper ${tees.length > 4 ? 'tight' : ''}"><div class="pline"><div><b>${esc(c.name)}</b><span>${esc([placeOf(c), 'Par ' + sumOf(c.par)].filter(Boolean).join(' · '))}</span></div><span>Date ________________</span></div>
        ${ccTables(c, tees, cc.lines)}
        <div class="pline"><span>${tees.filter(ratingOf).map(t => `${esc(teeName(t))} ${ratingOf(t)}`).join(' &nbsp;·&nbsp; ')}</span><span>Scorer ______________ &nbsp; Attest ______________</span></div></div></div></div>`;
  }
  // The section for the Scorecard tab, or '' when there are no courses to show. under: a round is shown above it.
  function ccSection(under) {
    layIndex();
    const all = cardCourses(); if (!all.length) return '';
    const l = ccList(all);
    return `<section class="cc ${cc.open ? 'open' : ''} ${under ? 'under noprint' : ''}" data-view="${ccView()}" aria-label="Course scorecards"><h1>Course scorecards</h1>${ccViews()}
      <div class="cctwo"><div class="ccside"><label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="ccQ" type="search" placeholder="Search ${nCourses(clubs(all).length)}" autocomplete="off" enterkeyhint="search" value="${esc(cc.q)}" aria-label="Search course scorecards"></label><div id="ccCtl">${l.ctl}</div><div id="ccList">${l.body}</div></div>
      <div class="ccmain" id="ccMain">${ccMain(ccCourse(all))}</div></div></section>`;
  }
  // Redraw the cards without touching the round above them or the search box.
  function drawCc() {
    const sec = $('#summary .cc'); if (!sec) { if (view === 'summary') renderSummary(); return; }
    const all = cardCourses(); if (!all.length) { renderSummary(); return; }
    sec.classList.toggle('open', cc.open); sec.dataset.view = ccView(); drawCcList(all); $('#ccMain').innerHTML = ccMain(ccCourse(all));
  }
  // On phones, bring the map to the top when it swaps between the course and a hole.
  const layTop = () => { const x = $('#ccMain .laycard, #ccMain .layhole'); if (x) window.scrollTo(0, Math.max(0, x.getBoundingClientRect().top + scrollY - $('.top').offsetHeight - 64)); };
  const ccTop = () => { const s = $('#summary .cc'); if (s && innerWidth < 900) window.scrollTo(0, Math.max(0, s.getBoundingClientRect().top + scrollY - $('.top').offsetHeight - 10)); };
  document.addEventListener('input', e => { if (e.target.id === 'ccQ') { cc.q = e.target.value; pick.cc.st.q = 'All'; drawCcList(); $('#ccList').scrollTop = 0; } });
  document.addEventListener('change', e => {
    const t = e.target, again = id => { const x = $(id); if (x) x.focus({ preventScroll: true }); };
    if (t.name === 'ccView') { settings.courseView = t.value; saveSettings(); cc.open = false; drawCc(); $('#ccList').scrollTop = 0; }
    else if (t.id === 'ccState') { ccState(t.value); drawCc(); $('#ccList').scrollTop = 0; again('#ccState'); }
    else if (t.id === 'ccArea') { cc.area = t.value || null; drawCcList(); $('#ccList').scrollTop = 0; again('#ccArea'); }
    else if (t.id === 'ccHoles') { cc.holes = t.value; drawCcList(); $('#ccList').scrollTop = 0; again('#ccHoles'); }
  });
  // Areas and states on the maps work from the keyboard too.
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.ccmap g[data-act]')) { e.preventDefault(); e.target.closest('g').dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
  function renderSummary() {
    const el = $('#summary');
    if (cc.mode === 'print') { const c = ccCourse(cardCourses()); if (c) { el.innerHTML = ccPrintPage(c); return; } cc.mode = 'card'; }
    let r = round(viewRound) || activeRound() || db.rounds.slice().sort((a, b) => (b.date + b.updated).localeCompare(a.date + a.updated))[0];
    if (!r) { el.innerHTML = ccSection(false) || emptyState('No scorecards yet', 'Start a round and your scorecard shows up here.', '<button class="btn pri" data-act="newRound">Start a round</button>'); return; }
    viewRound = r.id;
    const st = stats(r.holes);
    const diff = differential(r);
    const isActive = db.active === r.id && !r.finished;
    el.innerHTML = `
      <div class="printonly"><b style="letter-spacing:.14em">CENTER | LINE SPORTS</b> · Golf Stats</div>
      <div class="row" style="margin-bottom:14px">
        <div style="min-width:0"><div class="eyebrow">${fmtDate(r.date)}${r.sample ? ' · <span class="tag">Sample</span>' : ''}</div>
        <h1 style="margin:0">${esc(r.course.name)}</h1>
        <div class="muted">${[r.course.tees && esc(r.course.tees) + ' tees', r.course.rating && 'Rating ' + r.course.rating, r.course.slope && 'Slope ' + r.course.slope, diff != null && 'Differential ' + diff].filter(Boolean).join(' · ')}</div></div>
        <span class="spacer"></span>
        <div class="row noprint">
          ${isActive ? `<button class="btn pri" data-go="play">Keep playing</button><button class="btn" data-act="finish">Finish round</button>` : ''}
          ${r.finished ? `<button class="btn" data-act="reopen">Edit holes</button>` : !isActive ? `<button class="btn pri" data-act="reopen">Resume round</button><button class="btn" data-act="finish">Finish round</button>` : ''}
          <button class="btn" data-act="editPlayers">${hasGroup(r) ? 'Players and games' : '+ Players'}</button>
          <button class="btn${r.finished ? ' pri' : ''}" data-act="emailRound">Email round</button>
          <button class="btn" data-act="share">Share image</button>
          <button class="btn" data-act="print">Print / PDF</button>
          <button class="btn danger" data-act="delRound">Delete</button>
        </div>
      </div>
      <div class="grid3" style="grid-template-columns:none">
        <div class="cardstyle noprint"><span class="muted">Card style</span>${cardPicker()}</div>
        <div class="card sccard">${scorecard(r)}</div>
      </div>
      <div class="grid3" style="margin-top:18px">
        <div class="card">${summaryCard(r, false)}</div>
        ${gamesCard(r)}
        <div class="card"><div class="eyebrow">Scoring</div><h2>By par</h2>
          ${[3, 4, 5].map(p => { const b = st.byPar[p]; return b[0] ? `<div class="statline">Par ${p}s <b>${(p + b[1] / b[0]).toFixed(2)} <small>· ${sgn1(b[1] / b[0])} · ${b[0]} hole${b[0] === 1 ? '' : 's'}</small></b></div>` : ''; }).join('') || '<p class="muted">No holes entered yet.</p>'}
          <h3>Score mix</h3>${mixBars(st)}</div>
        <div class="card"><div class="eyebrow">Tee shots</div><h2>Fairway misses</h2>${missBars(st)}
          <p class="note">Counted on par 4s and 5s where you picked a fairway result.</p></div>
        ${goalsCard(st)}
        ${sgCard(r.holes)}
        ${clubsCard(r.holes, 'this round')}
      </div>${ccSection(true)}`;
  }
  function mixBars(st) {
    const rows = [['Eagle+', st.dist.eagle], ['Birdie', st.dist.birdie], ['Par', st.dist.par], ['Bogey', st.dist.bogey], ['Double+', st.dist.dbl]];
    return rows.map(([k, v]) => `<div class="hbar"><span>${k}</span><div class="bar"><i style="width:${st.n ? 100 * v / st.n : 0}%"></i></div><b>${v}</b></div>`).join('');
  }
  function missBars(st) {
    if (!st.fwN) return '<p class="muted">No fairways recorded yet.</p>';
    const rows = [['Hit', st.fwHit], ['Left', st.fwL], ['Right', st.fwR], ['Short', st.fwS]];
    return rows.map(([k, v]) => `<div class="hbar"><span>${k}</span><div class="bar"><i style="width:${100 * v / st.fwN}%"></i></div><b>${pct(v, st.fwN)}%</b></div>`).join('');
  }
  const emptyState = (t, s, btn) => `<div class="card empty">${golfBallArt()}<h2>${t}</h2><p class="sub">${s}</p>${btn || ''}</div>`;

  /* ---------- Stats over time ---------- */
  let statN = 10, statCourse = '';
  function renderStats() {
    const el = $('#stats');
    const pool = db.rounds.filter(r => r.finished && r.holes.some(h => h.done)).filter(r => !statCourse || r.courseId === statCourse)
      .sort((a, b) => (a.date + a.updated).localeCompare(b.date + b.updated));
    const rs = statN ? pool.slice(-statN) : pool;
    const courseIds = [...new Set(db.rounds.map(r => r.courseId))];
    const filters = `<div class="filters noprint">
      <div class="chips" role="group" aria-label="How many rounds">${[[5, 'Last 5'], [10, 'Last 10'], [20, 'Last 20'], [0, 'All']].map(([n, t]) => `<button data-act="statN" data-v="${n}" aria-pressed="${statN === n}">${t}</button>`).join('')}</div>
      <select data-act="statCourse" aria-label="Course"><option value="">All courses</option>${courseIds.map(id => { const r = db.rounds.find(x => x.courseId === id); return `<option value="${esc(id)}" ${statCourse === id ? 'selected' : ''}>${esc(r.course.name)}</option>`; }).join('')}</select>
    </div>`;
    if (!rs.length) { el.innerHTML = `<div class="eyebrow">Stats over time</div><h1>Your trends</h1>${filters}` + emptyState('No rounds to show', 'Finish a round (or load the sample rounds from the ⋯ menu) and your trends appear here. Rounds in progress are left out until you finish them.', '<button class="btn pri" data-act="newRound">Start a round</button>'); return; }
    const all = stats(rs.flatMap(r => r.holes));
    const per18 = v => all.n ? (v / all.n * 18) : 0;
    const full = rs.filter(r => r.holes.length === 18 && r.holes.every(h => h.done));
    const avg18 = full.length ? full.reduce((a, r) => a + stats(r.holes).strokes, 0) / full.length : null;
    const hi = handicapIndex();
    const tile = (k, v, d, hero) => `<div class="tile${hero ? ' hero' : ''}"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${d || '&nbsp;'}</div></div>`;
    const per = rs.map(r => ({ r, s: stats(r.holes) }));
    el.innerHTML = `<div class="eyebrow">Stats over time</div><h1>Your trends</h1>
      <p class="sub">${rs.length} round${rs.length === 1 ? '' : 's'}, ${all.n} holes${rs.some(r => r.sample) ? ' (includes sample rounds)' : ''}</p>
      ${filters}
      <div class="tiles">
        ${tile('Scoring average', avg18 != null ? avg18.toFixed(1) : sgn1(per18(all.toPar)), avg18 != null ? `${full.length} full 18-hole round${full.length === 1 ? '' : 's'}` : 'to par, per 18 holes', true)}
        ${tile('Handicap estimate', hi.value != null ? hi.value.toFixed(1) : '–', hi.value == null ? 'needs 3 rated rounds (two 9s = one)' : hi.sample ? 'from the sample rounds' : `from ${hi.n} rated rounds`)}
        ${tile('Fairways hit', all.fwN ? pct(all.fwHit, all.fwN) + '%' : '–', `${all.fwHit} of ${all.fwN}`)}
        ${tile('GIR', pct(all.gir, all.n) + '%', `${(per18(all.gir)).toFixed(1)} per 18 holes`)}
        ${tile('Putts per round', per18(all.putts).toFixed(1), 'per 18 holes')}
        ${tile('Putts per GIR', all.gir ? (all.puttsGir / all.gir).toFixed(2) : '–', `3-putts: ${per18(all.three).toFixed(1)} per 18`)}
        ${tile('Scrambling', all.scrN ? pct(all.scrY, all.scrN) + '%' : '–', `par or better after missing the green`)}
        ${tile('Sand saves', all.sandN ? pct(all.sandY, all.sandN) + '%' : '–', `${all.sandY} of ${all.sandN} · penalties ${per18(all.pen).toFixed(1)}/18`)}
      </div>
      <div class="charts">
        <div class="card chart"><div class="eyebrow">By round</div><h2>Score to par</h2>${barChart(per.map(({ r, s }) => ({ v: s.toPar, tip: `${fmtDate(r.date)} · ${esc(r.course.name)}<br>${s.strokes} (${sgn(s.toPar)}) over ${s.n} holes`, lab: shortDate(r.date) })), v => sgn(v))}
          <p class="note">Lower is better. 9-hole rounds show their 9-hole score.</p></div>
        <div class="card chart"><div class="eyebrow">By round</div><h2>Putts per 18 holes</h2>${barChart(per.map(({ r, s }) => ({ v: Math.round(s.putts / s.n * 18 * 10) / 10, tip: `${fmtDate(r.date)}<br>${s.putts} putts over ${s.n} holes`, lab: shortDate(r.date) })), v => String(v))}</div>
        <div class="card chart"><div class="eyebrow">By round</div><h2>Fairways and greens hit</h2>${lineChart(per, [
          { name: 'Fairways', color: '#2f7a50', get: s => s.fwN ? 100 * s.fwHit / s.fwN : null },
          { name: 'Greens', color: '#c77d14', get: s => 100 * s.gir / s.n, dash: '6 4' }])}</div>
        <div class="card"><div class="eyebrow">Scoring</div><h2>By par</h2>
          ${[3, 4, 5].map(p => { const b = all.byPar[p]; return b[0] ? `<div class="statline">Par ${p}s <b>${(p + b[1] / b[0]).toFixed(2)} <small>· ${sgn1(b[1] / b[0])} per hole</small></b></div>` : ''; }).join('')}
          <h3>Score mix</h3>${mixBars(all)}</div>
        <div class="card"><div class="eyebrow">Tee shots</div><h2>Fairway misses</h2>${missBars(all)}</div>
        ${clubsCard(rs.flatMap(r => r.holes), 'these rounds')}
        ${sgCard(rs.flatMap(r => r.holes), 'averaged over these rounds')}
        ${goalsOverTime(per)}
        ${holeByHole(rs)}
      </div>`;
  }
  function goalsOverTime(per) {
    const on = GOALS.filter(g => goalCfg(g).on), rows = per.filter(p => p.s.n >= 9);
    if (!on.length || !rows.length) return '';
    return `<div class="card"><div class="eyebrow">Your goals</div><h2>How often you hit them</h2>${on.map(g => {
      const res = rows.map(p => goalResults(p.s).find(x => x.g === g)).filter(Boolean), met = res.filter(x => x.met).length;
      return `<div class="hbar"><span>${esc(g.label(goalCfg(g).t))}</span><div class="bar"><i style="width:${res.length ? 100 * met / res.length : 0}%"></i></div><b>${met}/${res.length}</b></div>`; }).join('')}
      <p class="note">Rounds in this selection with at least 9 holes.</p></div>`;
  }
  const shortDate = s => { try { return new Date(s + 'T12:00').toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }); } catch (e) { return s; } };
  function holeByHole(rs) {
    const cid = statCourse || (new Set(rs.map(r => r.courseId)).size === 1 ? rs[0].courseId : '');
    if (!cid) return `<div class="card"><div class="eyebrow">Holes</div><h2>Best and worst holes</h2><p class="muted">Pick one course above to see how you play each hole.</p></div>`;
    const byN = {};
    rs.filter(r => r.courseId === cid).forEach(r => r.holes.forEach(h => { if (!h.done) return; (byN[h.n] = byN[h.n] || { n: h.n, par: h.par, c: 0, d: 0 }); byN[h.n].c++; byN[h.n].d += h.strokes - h.par; }));
    const list = Object.values(byN).map(x => ({ ...x, avg: x.d / x.c })).sort((a, b) => a.n - b.n);
    if (!list.length) return '';
    const sorted = list.slice().sort((a, b) => a.avg - b.avg);
    const best = sorted.slice(0, 3), worst = sorted.slice(-3).reverse();
    return `<div class="card chart" style="grid-column:1/-1"><div class="eyebrow">${esc(rs.find(r => r.courseId === cid).course.name)}</div><h2>Average to par, hole by hole</h2>
      ${barChart(list.map(x => ({ v: Math.round(x.avg * 100) / 100, lab: String(x.n), tip: `Hole ${x.n} · par ${x.par}<br>Average ${(x.par + x.avg).toFixed(2)} (${sgn1(x.avg)}) over ${x.c} round${x.c === 1 ? '' : 's'}` })), v => sgn1(v), 1100)}
      <div class="row" style="margin-top:10px;gap:24px"><span><b>Best:</b> ${best.map(x => `#${x.n} (${sgn1(x.avg)})`).join(', ')}</span><span><b>Toughest:</b> ${worst.map(x => `#${x.n} (${sgn1(x.avg)})`).join(', ')}</span></div></div>`;
  }
  function niceTicks(lo, hi, count) {
    const span = hi - lo || 1, raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
    for (let v = a; v <= b + 1e-9; v += step) t.push(Math.round(v * 100) / 100);
    return t;
  }
  // One-series bar chart from a zero baseline; every bar has a hover/tap tooltip.
  function barChart(items, fmt, W) {
    W = innerWidth < 600 ? 380 : (W || 560);
    const H = 210, L = 34, R = 8, T = 10, B = 26;
    const vals = items.map(i => i.v);
    const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals, 1), 4);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const bw = (W - L - R) / items.length, w = Math.max(2, Math.min(28, bw - 4));
    const every = Math.ceil(items.length / (W < 500 ? 7 : 12));
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">
      ${ticks.map(t => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('')}
      <line class="base" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>
      ${items.map((it, i) => { const x = L + i * bw + (bw - w) / 2, y0 = y(0), y1 = y(it.v), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
        const rr = Math.min(4, w / 2, h);
        const d = it.v >= 0 ? `M${x} ${y0}V${top + rr}Q${x} ${top} ${x + rr} ${top}H${x + w - rr}Q${x + w} ${top} ${x + w} ${top + rr}V${y0}Z` : `M${x} ${y0}V${top + h - rr}Q${x} ${top + h} ${x + rr} ${top + h}H${x + w - rr}Q${x + w} ${top + h} ${x + w} ${top + h - rr}V${y0}Z`;
        return `<g class="b" data-tip="${esc(it.tip)}"><rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"/><path d="${d}" fill="#2f7a50"/></g>${i % every === 0 ? `<text class="ax" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(it.lab)}</text>` : ''}`; }).join('')}
    </svg>`;
  }
  // Two percentage series on one 0–100 axis, with a legend and labels at the line ends.
  function lineChart(per, series) {
    const W = innerWidth < 600 ? 400 : 560, H = 210, L = 34, R = 72, T = 12, B = 26;
    const n = per.length, x = i => n === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (n - 1), y = v => T + (H - T - B) * (1 - v / 100);
    const every = Math.ceil(n / (W < 500 ? 5 : 10));
    const ends = [];
    const out = series.map(s => {
      const pts = per.map((p, i) => [i, s.get(p.s)]).filter(p => p[1] != null);
      if (!pts.length) return '';
      const last = pts[pts.length - 1];
      ends.push({ y: y(last[1]), name: s.name, v: Math.round(last[1]), color: s.color });
      return `<path d="${pts.map((p, k) => (k ? 'L' : 'M') + x(p[0]) + ' ' + y(p[1])).join('')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>
        ${pts.map(p => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/>`).join('')}`;
    }).join('');
    ends.sort((a, b) => a.y - b.y);
    if (ends.length === 2 && ends[1].y - ends[0].y < 16) { const m = (ends[0].y + ends[1].y) / 2; ends[0].y = m - 8; ends[1].y = m + 8; }
    return `<div class="legend" style="margin:0 0 6px">${series.map(s => `<span><svg width="22" height="10" aria-hidden="true"><line x1="0" x2="22" y1="5" y2="5" stroke="${s.color}" stroke-width="2" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/></svg> ${s.name}</span>`).join('')}</div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Fairways and greens hit per round, percent">
      ${[0, 25, 50, 75, 100].map(t => `<line class="${t ? 'gl' : 'base'}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t}%</text>`).join('')}
      ${per.map((p, i) => `<g class="b" data-tip="${esc(fmtDate(p.r.date))}<br>Fairways ${p.s.fwN ? p.s.fwHit + '/' + p.s.fwN : '–'} · Greens ${p.s.gir}/${p.s.n}"><rect x="${x(i) - (W - L - R) / Math.max(1, n - 1) / 2}" y="${T}" width="${(W - L - R) / Math.max(1, n - 1)}" height="${H - T - B}" fill="transparent"/></g>${i % every === 0 ? `<text class="ax" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(shortDate(p.r.date))}</text>` : ''}`).join('')}
      ${out}
      ${ends.map(e => `<text x="${W - R + 8}" y="${e.y + 4}" font-size="12" fill="#183d2b" font-weight="600">${e.name} ${e.v}%</text>`).join('')}
    </svg>`;
  }

  /* ---------- Rounds list ---------- */
  function renderRounds() {
    const el = $('#rounds');
    const rs = db.rounds.slice().sort((a, b) => (b.date + b.updated).localeCompare(a.date + a.updated));
    el.innerHTML = `<div class="row"><div><div class="eyebrow">History</div><h1>Rounds</h1></div><span class="spacer"></span><button class="btn pri" data-act="newRound">+ New round</button></div>
      ${rs.length ? `<div class="list" style="margin-top:14px">${rs.map(roundCard).join('')}</div>`
        : emptyState('No rounds yet', 'Your rounds are listed here, newest first.', '')}`;
  }

  const PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  const numDate = d => { try { return new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'numeric', day: 'numeric', year: 'numeric' }); } catch (e) { return d; } };
  // One round in the Rounds list: course and date across the top, the score, then FW / GIR / Up & down / Putts.
  function roundCard(r) {
    const s = stats(r.holes), all = s.n === r.holes.length;
    const birdies = s.dist.birdie + s.dist.eagle;
    return `<button class="rcard" data-act="viewRound" data-r="${r.id}">
      <span class="rtop">${PIN}<b>${esc(r.course.name)}${r.course.tees ? ` <span class="muted" style="font-weight:600;font-size:15px">· ${esc(r.course.tees)}</span>` : ''}</b><span class="rdate">${numDate(r.date)}</span></span>
      <span class="rmid">
        <span class="rscore">${s.n ? s.strokes : '–'}</span>
        <span class="rmeta">${s.n ? `<span><span class="rpar${s.toPar < 0 ? ' under' : ''}">${sgn(s.toPar)}</span></span>` : ''}<span>${all ? r.holes.length + ' holes' : 'Thru ' + s.n + ' of ' + r.holes.length}</span></span>
        ${birdies ? `<span class="rmeta"><span style="color:var(--red);letter-spacing:2px">${'●'.repeat(Math.min(birdies, 6))}</span><span>${birdies} birdie${birdies === 1 ? '' : 's'} or better</span></span>` : ''}
        ${!r.finished ? '<span class="tag">In progress</span>' : r.sample ? '<span class="tag">Sample</span>' : ''}
      </span>
      <span class="rtiles">
        <span><b>${s.fwN ? pct(s.fwHit, s.fwN) + '%' : '–'}</b>FW</span>
        <span><b>${s.n ? pct(s.gir, s.n) + '%' : '–'}</b>GIR</span>
        <span><b>${s.scrN ? pct(s.scrY, s.scrN) + '%' : '–'}</b>Up&amp;Dn</span>
        <span><b>${s.n ? s.putts : '–'}</b>Putts</span>
      </span>${hasGroup(r) ? `<span class="rwith">With ${others(r).map(p => esc(p.name)).join(', ')}${(() => { const g = r.games || {}; const t = [g.skins && 'skins', g.nassau && 'Nassau'].filter(Boolean); return t.length ? ' · ' + t.join(' and ') + (g.strokes ? ', with strokes' : '') : ''; })()}</span>` : ''}${goalChips(s)}</button>`;
  }

  /* ---------- Courses ---------- */
  function renderCourses() {
    const el = $('#courses');
    el.innerHTML = `<div class="row"><div><div class="eyebrow">Saved on this device</div><h1>Courses</h1></div><span class="spacer"></span><button class="btn" data-act="newCourse">+ Add by hand</button><button class="btn pri" data-act="findCourse">Find a course</button></div>
      <div style="margin-top:14px">${sheetBar()}</div>
      ${db.courses.length ? `<div class="list" style="margin-top:14px">${db.courses.map(c => { const par = c.holes.reduce((a, h) => a + h.par, 0), yd = c.holes.reduce((a, h) => a + (h.yards || 0), 0), n = db.rounds.filter(r => playedOn(r, c.id)).length; return `<button class="item" data-act="editCourse" data-c="${c.id}">
        <span class="big">${par}<small>par</small></span>
        <span class="t"><b>${esc(c.name)}</b><span>${[c.tees && esc(c.tees) + ' tees', c.holes.length + ' holes', yd && yd + ' yds', c.rating && c.slope && c.rating + ' / ' + c.slope, n + ' round' + (n === 1 ? '' : 's')].filter(Boolean).join(' · ')}</span>${c.src ? `<small class="fromlist">From ${inSheet(c.src.id) ? 'your Google Sheet' : 'the course list'}</small>` : ''}</span></button>`; }).join('')}</div>${db.courses.some(c => c.og) ? oglCredit() : ''}`
        : emptyState('No courses yet', 'Find your course by name or near you, or add it by hand: name, par for each hole, and (if you like) yardage, handicap, rating and slope.', '<div class="row" style="justify-content:center"><button class="btn" data-act="newCourse">Add by hand</button><button class="btn pri" data-act="findCourse">Find a course</button></div>')}`;
  }
  let draft = null, afterCourse = null, draftNotes = null;   // draftNotes: what to check on a course filled in from the online search
  function courseEditor(c, then) {
    afterCourse = then || null; draftNotes = null;
    draft = c ? JSON.parse(JSON.stringify(c)) : { id: null, name: '', tees: '', rating: null, slope: null, holes: STD_PARS.map((p, i) => ({ par: p, yards: null, hcp: STD_HCP[i] })) };
    sheet(`<h2>${c ? 'Edit course' : 'Add a course'}</h2><div id="courseForm"></div>`);
    drawCourseForm();
  }
  function drawCourseForm() {
    const c = draft, f = $('#courseForm'); if (!f) return;
    const par = c.holes.reduce((a, h) => a + h.par, 0);
    f.innerHTML = `${draftNotes ? checkNotes() : ''}
      <label class="field"><span>Course name</span><input data-k="name" value="${esc(c.name)}" placeholder="e.g. Pine Valley Muni" autocomplete="off"></label>
      <div class="fields2">
        <label class="field"><span>Tees</span><select data-k="tees">${(allTees().includes(c.tees) || !c.tees ? allTees() : [c.tees, ...allTees()]).map(t => `<option ${t === (c.tees || 'White') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Holes</span><select data-k="size"><option value="18" ${c.holes.length === 18 ? 'selected' : ''}>18</option><option value="9" ${c.holes.length === 9 ? 'selected' : ''}>9</option></select></label>
        <label class="field"><span>Course rating</span><input data-k="rating" inputmode="decimal" value="${c.rating ?? ''}" placeholder="71.2"></label>
        <label class="field"><span>Slope</span><input data-k="slope" inputmode="numeric" value="${c.slope ?? ''}" placeholder="125"></label>
      </div>
      <p class="note" style="margin-top:-4px">Rating and slope are on the scorecard. They are only needed for the handicap estimate.</p>
      <details class="more quick" ${c.id || draftNotes ? '' : 'open'}><summary>Quick fill</summary>
        <span class="label">Common layouts</span>
        <div class="chips" role="group" aria-label="Fill pars from a common layout">${Object.keys(LAYOUTS).map(k => `<button type="button" data-act="layout" data-v="${k}">${k}</button>`).join('')}</div>
        <span class="label">Or paste the scorecard</span>
        <textarea id="pasteCard" rows="4" placeholder="Copy the rows from the course website or type them, e.g.&#10;Par 4 4 3 5 4 4 3 4 5 36&#10;Yards 402 365 158 512 …&#10;Handicap 7 1 15 11 …"></textarea>
        <button type="button" class="btn small" data-act="pasteFill">Fill from text</button>
        <p class="note">Rows labeled Par, Yards (or a tee color) and Handicap are picked up, front and back nine on separate rows is fine, and totals are skipped. Rating and slope are read too.</p>
      </details>
      <h3>Holes · par ${par}</h3>
      <table class="holes-edit"><thead><tr><th>#</th><th>Par</th><th>Yards</th><th>Hcp</th></tr></thead><tbody>
      ${c.holes.map((h, i) => `<tr><td>${i + 1}</td><td><div class="parpick" role="group" aria-label="Hole ${i + 1} par">${[3, 4, 5].map(p => `<button type="button" data-act="cpar" data-i="${i}" data-v="${p}" aria-pressed="${h.par === p}">${p}</button>`).join('')}</div></td>
        <td><input data-h="${i}" data-f="yards" inputmode="numeric" value="${h.yards ?? ''}" aria-label="Hole ${i + 1} yards"></td>
        <td><input data-h="${i}" data-f="hcp" inputmode="numeric" value="${h.hcp ?? ''}" aria-label="Hole ${i + 1} handicap"></td></tr>`).join('')}
      </tbody></table>
      <div class="row" style="margin-top:18px">
        ${c.id ? '<button class="btn danger" data-act="delCourse">Delete</button>' : ''}
        <span class="spacer"></span><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="saveCourse">Save course</button>
      </div>`;
  }
  // Quick fill: common par layouts, and a forgiving parser for a pasted scorecard.
  const LAYOUTS = {
    'Par 72': STD_PARS,
    'Par 71': [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 4, 4, 3, 4, 5],
    'Par 70': [4, 4, 3, 4, 4, 4, 3, 4, 5, 4, 4, 3, 4, 4, 4, 3, 4, 5],
    'Par 3 course': Array(18).fill(3),
    '9 holes, par 36': STD_PARS.slice(0, 9),
  };
  function parseScorecard(text) {
    const out = { par: [], yards: [], hcp: [], rating: null, slope: null };
    const m1 = /rating\D{0,12}(\d{2}(?:\.\d)?)/i.exec(text), m2 = /slope\D{0,12}(\d{2,3})/i.exec(text);
    if (m1) out.rating = parseFloat(m1[1]);
    if (m2) out.slope = parseInt(m2[1], 10);
    const unlabeled = [];
    text.split(/\r?\n/).forEach(line => {
      const label = line.replace(/[\d.,\s\t|/-]+/g, ' ').trim().toLowerCase();
      const nums = (line.match(/\d+/g) || []).map(Number);
      if (!nums.length || /rating|slope/.test(label)) return;
      if (/^(hole|holes|#)\b/.test(label)) return;
      if (/\bpar\b/.test(label)) out.par.push(...nums.filter(n => n >= 3 && n <= 6));
      else if (/hcp|handicap|hdcp|\bsi\b|stroke|index/.test(label)) out.hcp.push(...nums.filter(n => n >= 1 && n <= 18));
      else if (/yard|yds|black|blue|gold|copper|white|red|silver|bronze|green|tee|men|women|back|middle|forward/.test(label)) out.yards.push(...nums.filter(n => n >= 50 && n <= 700));
      else unlabeled.push(nums);
    });
    // A row with no label: 9 or 18 numbers between 3 and 6 is the par row.
    if (!out.par.length) unlabeled.forEach(nums => { const p = nums.filter(n => n >= 3 && n <= 6); if (p.length >= 9 && p.length >= nums.length - 3) out.par.push(...p); });
    if (!out.yards.length) unlabeled.forEach(nums => { const y = nums.filter(n => n >= 50 && n <= 700); if (y.length >= 9) out.yards.push(...y); });
    ['par', 'yards', 'hcp'].forEach(k => { out[k] = out[k].slice(0, 18); });
    return out;
  }
  function readCourseForm() {
    const f = $('#courseForm'); if (!f) return;
    $$('[data-k]', f).forEach(i => {
      const k = i.dataset.k;
      if (k === 'size') return;
      if (k === 'rating' || k === 'slope') { const v = parseFloat(i.value); draft[k] = isFinite(v) && v > 0 ? v : null; }
      else draft[k] = i.value.trim();
    });
    $$('[data-h]', f).forEach(i => { const v = parseInt(i.value, 10); draft.holes[+i.dataset.h][i.dataset.f] = isFinite(v) && v > 0 ? v : null; });
  }

  /* ---------- New round ----------
     Two steps: the course, then the tees. Phones show one at a time, a wide screen shows both side by side.
     Any course works: one that isn't in db.courses yet is copied there at Tee off. sr is what's picked so far:
     c = the course's id in srCourses(), tee = the id its copy in db.courses has (teeId), which = the holes, as startRound() takes them. */
  let sr = null;
  const AT_COURSE = 1;        // miles from the clubhouse that count as being at the course
  const srWide = () => innerWidth >= 900;
  const teeId = (c, t) => t.local || GC.toLocal(c, t.name).id;
  // The list, plus courses only in db.courses (added by hand or edited), with their sets of tees together.
  function srCourses() {
    const all = listed(), ids = new Set(all.map(c => c.id)), by = new Map();
    for (const c of db.courses) {
      if (c.src && ids.has(c.src.id)) continue;
      const k = fold(c.name) + '|' + c.holes.length, t = { name: c.tees || '', rating: c.rating, slope: c.slope, yards: c.holes.map(h => h.yards), local: c.id };
      if (by.has(k)) by.get(k).tees.push(t);
      else by.set(k, { id: 'my-' + c.id, name: c.name, city: '', state: '', holes: c.holes.length, par: c.holes.map(h => h.par), hcp: c.holes.map(h => h.hcp), tees: [t] });
    }
    by.forEach(c => c.tees.sort((a, b) => teeYards(b) - teeYards(a)));
    return all.concat([...by.values()]);
  }
  const roundsNewest = () => db.rounds.filter(r => !r.sample).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.updated || 0) - (a.updated || 0));
  // Your rounds, newest first, each with the course and tees it was played on: { r, g, c, tee }.
  function srPlayed(gs) {
    const at = new Map();
    gs.forEach(g => g.all.forEach(c => c.tees.forEach(t => { const id = teeId(c, t); if (!at.has(id) || t.local) at.set(id, { g, c, tee: id }); })));
    return roundsNewest().map(r => { const x = at.get(courseIdsOf(r)[0]); return x && { r, ...x }; }).filter(Boolean);
  }
  // The length you usually play, over 18 holes: the middle one of your last ten rounds that have yards.
  function usualYards() {
    const ys = roundsNewest().filter(r => r.holes.length && r.holes.every(h => h.yards)).slice(0, 10).map(r => sumOf(r.holes.map(h => h.yards)) / r.holes.length * 18).sort((a, b) => a - b);
    return ys.length ? Math.round(ys[Math.floor(ys.length / 2)] / 100) * 100 : null;
  }
  // Which holes a round was, in the words startRound() takes.
  function whichOf(r) {
    const ids = courseIdsOf(r);
    return ids.length === 2 ? 'with:' + ids[1] : r.course.size === 18 && r.holes.length === 9 ? (r.holes[0].n > 9 ? 'back' : 'front') : 'all';
  }
  // The round Play again repeats: your last one, while its courses are still in your list.
  function againRound() { const r = roundsNewest()[0]; return r && courseIdsOf(r).every(course) ? r : null; }
  function againCard(r) {
    const n = nineOf(r.course), t = r.course.tees, which = whichOf(r), y = r.holes.every(h => h.yards) ? sumOf(r.holes.map(h => h.yards)) : 0;
    return `<div class="card again"><div class="eyebrow">Play again</div><h2>${esc(n ? n.club : r.course.name)}</h2>
      <p class="sub">${n ? `<b>${esc(n.nines)}</b><br>` : ''}${t ? `<i class="tdot" style="background:${teeFill(t)}" aria-hidden="true"></i>` : ''}${esc([t && t + ' tees', y && yd(y) + ' yds', { front: 'Front 9', back: 'Back 9' }[which] || r.holes.length + ' holes'].filter(Boolean).join(' · '))}</p>
      <button class="btn pri wide" data-act="playAgain" data-r="${esc(r.id)}">Tee off →</button><button class="btn wide" data-act="newRound">Play another course or tees</button></div>`;
  }

  // pre: the id of a course in db.courses to start with, when it was just picked somewhere else.
  function newRound(pre) {
    if (activeRound()) { confirmSheet('You have a round in progress', 'Finish it first, or start a new one and keep the current round as unfinished?', 'Start new round', () => { db.active = null; save(); newRound(pre); }); return; }
    if (!srCourses().length) { findSheet(id => newRound(id)); toast('First, find the course you are playing.'); return; }
    sr = { c: null, tee: null, which: 'all', q: '', step: 'course', auto: !pre, wait: Date.now() + 4000 };
    pick.sr = { near: false, st: { near: 'All', q: 'All' } };
    sheet(`<div class="srl"><div class="srtop"><h2>Where are you playing?</h2><button class="btn small" data-act="close">Cancel</button></div>
        <div id="srBig"></div>
        <label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="srQ" type="search" autocomplete="off" enterkeyhint="search" aria-label="Search courses"></label>
        <div id="srList"></div>
        <p class="sub sradd">Not listed?</p><div class="row sraddrow"><button class="btn small" data-act="findFromRound">Look online</button><button class="btn small" data-act="newCourseFromRound">+ Add by hand</button></div></div>
      <div class="srr"><div class="srbody"><div id="srPick"></div>
        <details class="more" id="srMore"><summary><span id="srSum"></span><u>Change date or add players</u></summary><label class="field"><span>Date</span><input type="date" id="nrDate" value="${today()}"></label>${playersForm(null)}</details></div>
        <div class="srfoot" id="srFoot"></div></div>`);
    $('#sheet .panel').classList.add('srpanel');
    $('#srQ').addEventListener('input', e => { sr.q = e.target.value; pick.sr.st.q = 'All'; drawSrList(); });
    sr.redo = wirePlayersForm(srLocal);
    $('#srMore').addEventListener('input', srSummary); $('#srMore').addEventListener('change', srSummary); srSummary();
    if (pre) { for (const c of srCourses()) { const t = c.tees.find(x => teeId(c, x) === pre); if (t) { srChoose(c.id, pre); break; } } }
    drawStart(); locate(); setTimeout(drawStart, 4100);
    if (mySheet && Date.now() - mySheet.fetched > 6e4) loadSheet().catch(() => {});
    if (siteStale(36e5)) loadSite().catch(() => {});
    if (Date.now() - shared.fetched > 36e5) loadList().then(drawOpen, () => {});
  }
  function srSummary() {
    const d = $('#nrDate').value, names = $$('#srMore [data-pname]').map(x => x.value.trim()).filter(Boolean);
    $('#srSum').textContent = `${!d || d === today() ? 'Today' : fmtDate(d)} · ${names.length ? 'With ' + names.join(', ') : 'Just me'} · `;
  }
  const srNow = () => { const c = sr && srCourses().find(x => x.id === sr.c), t = c && c.tees.find(x => teeId(c, x) === sr.tee); return { c, t }; };
  // The picked course as it is, or will be, in db.courses.
  function srLocal() { const { c, t } = srNow(); return t ? course(teeId(c, t)) || GC.toLocal(c, t.name) : null; }
  // Picks a course, with the tees you played there last, or the ones closest to your usual length.
  function srChoose(id, tee) {
    const gs = clubs(srCourses()), g = gs.find(x => x.all.some(c => c.id === id)); if (!g) return;
    const last = srPlayed(gs).find(x => x.g === g);
    const c = !tee && last && g.nines ? last.c : g.all.find(x => x.id === id);
    sr.c = c.id; sr.which = 'all'; sr.tee = tee || null; sr.step = 'tees';
    if (!tee) srTees(c, last && last.c === c ? last.tee : null);
    wantCards([c]);
    if (last && sr.tee === last.tee && /^with:/.test(whichOf(last.r)) && course(whichOf(last.r).slice(5))) sr.which = whichOf(last.r);
  }
  function srTees(c, want) {
    const has = id => c.tees.some(t => teeId(c, t) === id), s = srSuggest(c);
    sr.tee = want && has(want) ? want : s ? teeId(c, s) : c.tees.length === 1 ? teeId(c, c.tees[0]) : null;
  }
  function srSuggest(c) {
    const u = usualYards(), far = t => Math.abs(teeYards(t) / c.par.length * 18 - u), ts = c.tees.filter(teeYards);
    return u && ts.length > 1 ? ts.reduce((a, b) => far(b) < far(a) ? b : a) : null;
  }
  // The big buttons: where you are now (or your last course), then the courses you play most.
  function srBigs(gs, played) {
    const info = new Map(); played.forEach(x => { const i = info.get(x.g); if (i) i.n++; else info.set(x.g, { n: 1, x }); });
    const mi = g => findPos && Date.now() - findPos.t < 15 * 6e4 ? GC.miles(findPos, g.all[0]) : null;
    const here = gs.filter(g => { const d = mi(g); return d != null && d <= AT_COURSE; }).sort((a, b) => (info.has(b) - info.has(a)) || mi(a) - mi(b)).slice(0, 3);
    const mine = [...info.keys()], usual = mine.slice(0, 1).concat(mine.slice(1).sort((a, b) => info.get(b).n - info.get(a).n)).filter(g => !here.includes(g));
    const wait = !here.length && findWait && !findPos && Date.now() < sr.wait;
    const out = here.map(g => ({ g, top: here.length > 1 ? 'You\'re near' : 'You\'re at', here: true }));
    if (!out.length && !wait && usual.length) out.push({ g: usual.shift(), top: 'Your last course' }); else if (wait) usual.shift();
    usual.slice(0, 3 - Math.max(out.length, wait ? 1 : 0)).forEach(g => out.push({ g }));
    return { wait, rows: out.map(o => { const i = info.get(o.g), c = i ? i.x.c : o.g.all[0], t = i && c.tees.find(t => teeId(c, t) === i.x.tee);
      return { ...o, c, sub: [placeOf(c), !i ? '' : o.top && t && t.name ? 'you play ' + t.name : i.n === 1 ? 'played once' : `played ${i.n} times`].filter(Boolean).join(' · ') }; }) };
  }
  const srGroups = () => clubs(srCourses());
  function drawSrList() {
    if (!sr || !$('#srList')) return;
    const gs = srGroups(), q = sr.q.trim(), box = $('.srl'), y = box.scrollTop, big = q ? { rows: [] } : srBigs(gs, srPlayed(gs));
    // On a wide screen the first course is opened right away, until you pick one yourself.
    if (sr.auto && srWide() && !q && big.rows[0] && big.rows[0].top) { const was = sr.c; srChoose(big.rows[0].c.id); sr.step = 'course'; if (was !== sr.c) drawSrPick(); }
    const pin = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M3 11 21 3l-8 18-2-8z"/></svg>', clock = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
    $('#srBig').innerHTML = (big.wait ? `<div class="srbig first wait" role="status"><i class="sric" aria-hidden="true">${pin}</i><span class="srt"><b>Checking where you are…</b></span></div>` : '')
      + big.rows.map((o, i) => `<button class="srbig${o.top && (!i || !o.here) ? ' first' : ''}" data-act="srPick" data-c="${esc(o.c.id)}"><i class="sric" aria-hidden="true">${o.here ? pin : clock}</i><span class="srt">${o.top ? `<em>${o.top}</em>` : ''}<b>${esc(o.g.name)}</b><span>${esc(o.sub)}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join('');
    $('#srQ').placeholder = 'Search ' + nCourses(gs.length);
    const l = courseList('sr', srCourses(), sr.q, (g, c) => { const on = g.all.some(x => x.id === sr.c); return { act: 'srPick', c: c.id, on, attr: '' }; }, `<p class="sub">No course matches “${esc(q)}”. Try fewer letters, or look online.</p>`);
    $('#srList').innerHTML = l.ctl + l.body; box.scrollTop = y;
  }
  function drawSrPick() {
    if (!sr || !$('#srPick')) return;
    const p = $('#sheet .panel'); p.dataset.step = sr.step;
    const { c, t } = srNow();
    $('.srr').classList.toggle('none', !c);
    if (!c) { $('#srPick').innerHTML = '<p class="sub srempty">Pick a course to see its tees.</p>'; $('#srFoot').innerHTML = ''; return; }
    const gs = srGroups(), g = gs.find(x => x.all.some(y => y.id === c.id)), last = srPlayed(gs).find(x => x.c.id === c.id), sug = last ? null : srSuggest(c), u = usualYards();
    const tees = c.tees.map(x => { const id = teeId(c, x), on = x === t, tag = last ? id === last.tee && 'Last time' : x === sug && 'Suggested', y = teeYards(x);
      return `<button class="srtee" data-act="srTee" data-t="${esc(id)}" aria-pressed="${on}"><i style="background:${teeFill(x.name)}" aria-hidden="true"></i><span class="srt"><b>${esc(teeName(x))}${tag ? ` <em>${tag}</em>` : ''}</b><span>${esc([x.rating && 'Rating ' + x.rating.toFixed(1), x.slope && 'Slope ' + x.slope].filter(Boolean).join(' · '))}</span></span>${y ? `<span class="sry"><b>${yd(y)}</b> yds</span>` : ''}</button>`; }).join('');
    const lc = srLocal(), nine = c.par.length === 9;
    const holes = !nine ? `<div class="clsort srholes" role="group" aria-label="Holes">${[['all', '18 holes'], ['front', 'Front 9'], ['back', 'Back 9']].map(([v, n]) => `<button data-act="srHoles" data-v="${v}" aria-pressed="${sr.which === v}">${n}</button>`).join('')}</div>`
      : lc ? `<label class="field srnine"><span>Holes</span><select id="nrHoles">${nineOptions(lc)}</select></label>` : '';
    $('#srPick').innerHTML = `<div class="srhead"><button class="btn small srback" data-act="srBack" aria-label="Back to courses">‹</button><h2>${esc(g.name)}</h2></div><p class="sub">${esc([placeOf(c), 'Par ' + sumOf(c.par), nine ? '9 holes' : (/\((\d+ holes)\)/.exec(c.name) || [])[1]].filter(Boolean).join(' · '))}</p>
      ${g.nines ? `<span class="label">Which nines?</span><div class="chips srnines" role="group" aria-label="Which nines">${g.all.map(x => `<button data-act="srNines" data-c="${esc(x.id)}" aria-pressed="${x.id === c.id}">${esc(nineOf(x).nines)}</button>`).join('')}</div>` : ''}
      <span class="label">Which tees?</span>${sug ? `<p class="note srhint">You usually play about ${yd(u)} yards${nine ? ' over 18 holes' : ''}.</p>` : ''}<div class="srtees" role="group" aria-label="Which tees">${tees}</div>${holes}`;
    const s = $('#nrHoles'); if (s) { s.value = sr.which; if (s.selectedIndex < 0) { sr.which = 'all'; s.value = 'all'; } s.addEventListener('change', () => { sr.which = s.value; }); }
    $('#srFoot').innerHTML = `${sr.bare === c.id && c.slim ? '<p class="note" role="status">The scorecard didn\'t load, so this round starts with par only. Yards and handicaps fill in when you have a signal.</p>' : ''}<button class="btn pri wide" data-act="startRound" ${t ? '' : 'disabled'}>${t ? `Tee off${t.name ? ' from ' + esc(t.name) : ''} →` : 'Pick your tees'}</button>`;
    sr.redo();
  }
  function drawStart() { if (!sr || !$('#srList')) return; drawSrPick(); drawSrList(); }
  // After a tap in the tee step: redraw it, with the keyboard focus where it was.
  function srTapped(b) {
    const d = { ...b.dataset }; drawSrPick();
    const again = $$(`#srPick [data-act="${d.act}"]`).find(x => x.dataset.t === d.t && x.dataset.c === d.c && x.dataset.v === d.v); if (again) again.focus({ preventScroll: true });
  }
  function srStep(step) {
    sr.step = step; drawStart();
    if (step === 'tees') { $('.srbody').scrollTop = 0; if (!srWide()) $('.srback').focus({ preventScroll: true }); }
  }
  function srStart() {
    const { c, t } = srNow(); if (!t) return;
    // The card is still on its way: tee off when it's here. Without a signal, a second tap starts with par only.
    if (c.slim && !course(teeId(c, t)) && !(sr.bare === c.id)) {
      const me = sr, same = () => { const n = sr === me && srNow(); return !!n && !!n.c && n.c.id === c.id && n.t && n.t.name === t.name && !!$('#srFoot'); }, b = $('#srFoot button'); b.disabled = true; b.textContent = 'Getting the scorecard…';
      wantCards([c], true).then(() => { if (!same()) return; if (srNow().c.slim) { sr.bare = c.id; drawSrPick(); } else srStart(); });
      return;
    }
    const id = teeId(c, t);
    if (!course(id)) db.courses.push({ ...GC.toLocal(c, t.name), updated: Date.now() });
    const bare = c.slim && !course(id).holes.some(h => h.yards);
    startRound(id, $('#nrDate').value, sr.which); sr = null;
    if (bare) { activeRound().bare = id; save(); }
  }
  // Everything on screen that shows the course list, after a new list came in.
  function drawOpen() { drawFind(); drawStart(); }
  // A 9-hole course can be played alone or as an 18 with any other nine (nines at the same club and tees first), or twice.
  function nineOptions(c) {
    const club = x => x.name.split(': ')[0], near = x => (club(x) === club(c) ? 0 : 2) + (x.tees === c.tees ? 0 : 1);
    const others = db.courses.filter(x => x.id !== c.id && x.holes.length === 9).sort((a, b) => near(a) - near(b) || a.name.localeCompare(b.name));
    const label = x => (x.name.includes(': ') && club(x) === club(c) ? x.name.split(': ').slice(1).join(': ') : x.name) + (x.tees && x.tees !== c.tees ? ' · ' + x.tees : '');
    return `<option value="all">9 holes</option><optgroup label="18 holes: this nine, then">${others.map(x => `<option value="with:${esc(x.id)}">+ ${esc(label(x))}</option>`).join('')}<option value="with:${esc(c.id)}">+ this nine again</option></optgroup>`;
  }
  function startRound(cid, date, which) {
    const second = /^with:/.test(which) ? course(which.slice(5)) : null, first = course(cid);
    const c = second ? { ...GC.joinNines(first, second), id: first.id + '+' + second.id } : first;
    let hs = c.holes.map((h, i) => ({ n: i + 1, par: h.par, yards: h.yards, hcp: h.hcp }));
    if (which === 'front') hs = hs.slice(0, 9); else if (which === 'back') hs = hs.slice(9);
    const r = { id: uid(), courseId: c.id, course: { name: c.name, tees: c.tees, rating: c.rating, slope: c.slope, size: c.holes.length }, date: date || today(),
      holes: hs.map(h => ({ ...h, strokes: h.par, putts: 2, fw: null, pen: 0, sand: false, done: false })), cur: 0, finished: false, updated: Date.now() };
    readPlayersForm(r);
    db.rounds.push(r); db.active = r.id; step = 1; save(); closeSheet(); go('play');
  }
  function finishRound(r) {
    r.gpsFrom = null; r.finished = true; r.updated = Date.now(); if (db.active === r.id) db.active = null; save();
    viewRound = r.id; go('summary'); toast('Round saved. Nice playing!');
  }

  /* ---------- Shared course list (golf/courses.json) ----------
     One file on the website lists courses anyone can pick. The app keeps the last copy it
     loaded (so it works offline), checks for a new one now and then, and ⋯ → Reload course
     list fetches it right away. Courses picked from it are copied into your own list (one set
     of tees each) and follow later updates, until you edit them by hand. */
  const GC = window.GolfCourses;
  const LKEY = KEY + '.courseList';
  let shared = (() => { try { const d = JSON.parse(localStorage.getItem(LKEY)); if (GC.validList(d)) return d; } catch (e) {} return { version: null, updated: null, courses: [], fetched: 0 }; })();
  const saveShared = () => { try { localStorage.setItem(LKEY, JSON.stringify(shared)); } catch (e) {} };
  let listBusy = null;
  function loadList() {
    if (!/^https?:$/.test(location.protocol)) return Promise.reject(new Error('offline page'));
    if (listBusy) return listBusy;
    listBusy = fetch('courses.json?t=' + Date.now(), { cache: 'no-store' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
      .then(d => {
        if (!GC.validList(d)) throw new Error('not a course list');
        // Right after a publish the website can still serve the older file for a minute: keep the newer one.
        if (shared.version && d.version && d.version < shared.version) { shared.fetched = Date.now(); saveShared(); return false; }
        const changed = d.version !== shared.version; useList(d); return changed;
      })
      .finally(() => { listBusy = null; });
    return listBusy;
  }
  function useList(d) {
    shared = { version: d.version || null, updated: d.updated || null, customTees: Array.isArray(d.customTees) ? d.customTees : [], courses: d.courses, fetched: Date.now() }; saveShared();
    return followLists();
  }
  // Courses picked from the course list or from your sheet follow changes made there.
  // filled: fillCards() just ran, so don't start it again.
  function followLists(again, filled) {
    let n = 0; const all = listed(), need = [];
    db.courses.forEach((c, i) => {
      if (!c.src) return;
      const sc = all.find(x => x.id === c.src.id);
      if (sc && (sc.slim || sc.old)) need.push(sc);
      if (!sc || sc.slim || !sc.tees.some(t => t.name === c.src.tee)) return;
      const nc = GC.toLocal(sc, c.src.tee);
      if (GC.localKey(nc) !== GC.localKey(c)) { db.courses[i] = { ...c, ...nc, id: c.id, updated: Date.now() }; n++; }
      // A round that started before the card came in gets its yards and handicaps now.
      for (const r of db.rounds) if (r.bare === c.id) {
        r.holes.forEach(h => { const x = nc.holes[h.n - 1]; if (x) { h.yards = h.yards || x.yards; if (r.courseId === c.id) h.hcp = h.hcp || x.hcp; } });
        delete r.bare; r.updated = Date.now(); if (r.id === db.active && view === 'play' && !$('#sheet')) renderPlay();
      }
    });
    // The cards worth having without a signal: picked courses and starred ones.
    const stars = favs(); if (stars.length) for (const g of clubs(all)) if (isFav(g, stars)) need.push(...g.all);
    wantCards(need, again);
    if (!filled) { fillCards(site, again); if (mySheet) fillCards(mySheet, again); }
    if (n) save();
    if (view === 'courses') renderCourses(); else if (view === 'summary' && cc.mode !== 'print') drawCc();
    return n;
  }
  /* ---------- Short lists and cards ----------
     A sheet whose script is version 2 (sheet-script.js) sends a short list: every course, without yards by hole or hole
     handicaps (slim: true). A card is read when its course is opened, and ahead of time for picked and starred courses,
     so those come first. fillCards() then reads the rest in the background. Cards read one by one are saved apart from
     the lists, the newest CARDS_KEPT of them. A list from
     an older script has every card in it, and none of this applies. */
  const CKEY = KEY + '.cards', CARDS_KEPT = 300;
  let cards = (() => { try { const d = JSON.parse(localStorage.getItem(CKEY)); if (d && typeof d === 'object' && !Array.isArray(d)) return d; } catch (e) {} return {}; })();
  function saveCards() {
    const all = Object.entries(cards);
    if (all.length > CARDS_KEPT) cards = Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, CARDS_KEPT));
    try { localStorage.setItem(CKEY, JSON.stringify(cards)); } catch (e) {}
  }
  const cardKey = (id, c) => id + '|' + c.name;
  // Put the saved cards into a list. A card that has changed in the sheet since is used until the new one is here (old).
  function putCards(src) { src.courses.forEach(c => { const k = cardKey(src.id, c), a = cards[k], b = allCards[k], x = (c.slim || c.old) && (a && b ? (b.stamp === c.stamp ? b : a) : a || b); if (x) Object.assign(c, x.card, { slim: false, old: x.stamp !== c.stamp }); }); }
  const toSave = ({ courses, noFill, ...d }) => d.raw ? d : { ...d, courses };
  const listSig = d => JSON.stringify(d.raw || d.courses);
  // A saved list, made ready to use. False when it isn't one.
  function openSaved(d) { if (d && d.raw) { d.courses = GC.readShort(d.raw.list, d.raw.places).courses; putCards(d); } return GC.validList(d); }
  // Two reads of one sheet at a time are one: a player can have the course list's own sheet connected too.
  const reading = {};
  function readOnce(id, fresh) {
    const k = id + !!fresh; if (reading[k]) return reading[k].then(d => ({ ...d, courses: d.courses.map(c => ({ ...c })) }));
    return reading[k] = GC.fetchSheet(id, fresh).finally(() => { delete reading[k]; });
  }
  /* Every card of a slim list, read in the background after it, so they open at once and work with no signal. They're
     in IndexedDB, which has far more room than localStorage. (Safari's engine lost cache storage on a reload in its test and
     private modes.) */
  const allCards = {}, filling = {};
  // Read a sheet's cards from the 'golf-cards' database, or save them when there are some to save.
  const cardsDb = (id, save) => new Promise((ok, no) => {
    const o = indexedDB.open('golf-cards', 1); o.onupgradeneeded = () => o.result.createObjectStore('cards'); o.onerror = () => no(o.error);
    o.onsuccess = () => { const t = o.result.transaction('cards', save ? 'readwrite' : 'readonly'), s = t.objectStore('cards'), q = save ? s.put(save, id) : s.get(id);
      t.oncomplete = () => { o.result.close(); ok(q.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
  });
  const missing = src => src.courses.filter(c => c.slim || c.old);
  function fillCards(src, again) {
    if (!src || !src.raw || src.noFill > Date.now() - 6e4 && !again   // it just failed: a new list, a signal or a minute later tries again
       || !window.indexedDB || filling[src.id] || !missing(src).length) return;
    const id = src.id, now = () => [mySheet, site].filter(s => s && s.id === id);
    const take = got => { Object.assign(allCards, got); now().forEach(putCards); };
    const readSaved = filling[id + ' read'] ? Promise.resolve() : cardsDb(id).then(d => { if (d) take(d); }).catch(() => {});
    filling[id + ' read'] = true;
    filling[id] = readSaved.then(async () => {
      const s = now()[0], need = s ? missing(s) : []; if (!need.length) return;
      const got = await (need.length > 20 ? GC.fetchAllCards(id) : GC.fetchCards(id, need)), fresh = {};
      for (const c of s.courses) if (got.has(c.name)) fresh[cardKey(id, c)] = { stamp: c.stamp, card: got.get(c.name) };
      take(fresh);
      const keep = {}; for (const c of s.courses) { const k = cardKey(id, c); if (allCards[k]) keep[k] = allCards[k]; }
      await cardsDb(id, keep);
    }).catch(() => { now().forEach(s => { s.noFill = Date.now(); }); }).then(() => { delete filling[id]; followLists(false, true); if (view === 'summary' && cc.mode !== 'print') drawCc(); drawOpen(); });
  }
  const cardBusy = {};
  // Read the cards of these courses that aren't here or have changed. Resolves when that's done, also if it failed (c.failed).
  // A card that failed is only asked for again when again is set.
  function wantCards(cs, again) {
    const wait = [], by = new Map();
    for (const c of new Set(cs)) {
      if (!c.slim && !c.old || c.failed && !again) continue;
      const src = mySheet && mySheet.courses.includes(c) ? mySheet : site.courses.includes(c) ? site : null; if (!src) continue;
      const k = cardKey(src.id, c); if (cardBusy[k]) { wait.push(cardBusy[k]); continue; }
      delete c.failed; if (!by.has(src.id)) by.set(src.id, []); by.get(src.id).push({ c, k });
    }
    by.forEach((xs, id) => {
      const job = GC.fetchCards(id, xs.map(x => x.c)).catch(() => new Map()).then(got => {
        xs.forEach(({ c, k }) => { delete cardBusy[k]; const card = got.get(c.name); if (card) cards[k] = { stamp: c.stamp, at: Date.now(), card }; });
        if (got.size) saveCards();
        // The lists may have been read again meanwhile, so look the courses up in them now.
        for (const s of [mySheet, site]) if (s && s.id === id) { putCards(s); xs.forEach(({ c, k }) => { if (!got.get(c.name)) s.courses.forEach(x => { if (cardKey(id, x) === k) x.failed = true; }); }); }
        if (got.size) followLists(); else if (view === 'summary' && cc.mode !== 'print') drawCc();
        drawOpen();
      });
      xs.forEach(({ k }) => { cardBusy[k] = job; }); wait.push(job);
    });
    return Promise.all(wait);
  }
  /* The course list's Google Sheet. Everyone gets its courses, added to the ones in courses.json, with nothing to
     connect. It's the site owner's sheet, read through the same script as a player's own one. This is the id in the
     script's Web app link (the part between /s/ and /exec); empty turns it off. Players keep the last copy they read,
     and nothing waits for the sheet, so the app works when Google is slow, down or over the script's daily limits. */
  const SITE_SHEET = 'AKfycbwnaULN3rg3W0YyCC3h4HzNXwcd8PoLfJmC2TcWbJMPrGLKGi4NG19tQRqNJF3yas8dvQ';
  const SKEYL = KEY + '.siteSheet';
  let site = (() => { try { const d = JSON.parse(localStorage.getItem(SKEYL)); if (SITE_SHEET && openSaved(d)) return d.id === SITE_SHEET ? d : { ...d, id: SITE_SHEET, fetched: 0 }; } catch (e) {} return { id: SITE_SHEET, courses: [], fetched: 0 }; })();
  let siteBusy = null, siteFailed = false;
  const siteStale = ms => !!SITE_SHEET && Date.now() - site.fetched > ms;
  function loadSite(fresh) {
    if (!SITE_SHEET || !/^https?:$/.test(location.protocol)) return Promise.resolve(false);
    if (siteBusy) return siteBusy;
    siteBusy = readOnce(SITE_SHEET, fresh).then(d => {
      const changed = listSig(d) !== listSig(site);
      site = { id: SITE_SHEET, courses: d.courses, raw: d.raw, fetched: Date.now() }; siteFailed = false; putCards(site);
      try { localStorage.setItem(SKEYL, JSON.stringify(toSave(site))); } catch (e) {}
      followLists(); return changed;
    }, e => { siteFailed = true; throw e; }).finally(() => { siteBusy = null; drawOpen(); });
    drawOpen();
    return siteBusy;
  }
  const listCount = () => clubs([...new Map(shared.courses.concat(site.courses).map(c => [c.id, c])).values()]).length;
  const listLoaded = () => !!shared.fetched && (!SITE_SHEET || !!site.fetched || site.courses.length > 0);
  const listLabel = () => listLoaded() || listCount() ? `${nCourses(listCount())}${!SITE_SHEET && shared.updated ? ', updated ' + fmtDate(shared.updated) : ''}` : 'Not loaded yet';
  function reloadList() {
    toast('Checking for a new course list…');
    if (mySheet) loadSheet(mySheet.id, true).catch(e => { const m = sheetFail(e); toast(m.length > 120 ? 'Couldn\'t read your Google Sheet. To see why, tap Courses, Add or update, then Read it again.' : m); });
    return Promise.allSettled([loadList(), loadSite(true)]).then(all => {
      drawOpen();
      if (all.some(x => x.status === 'rejected')) { toast(listCount() ? 'Couldn\'t reach the course list. Using the copy saved on this device.' : 'Couldn\'t reach the course list. Try again in a few minutes.'); return; }
      const ch = all.some(x => x.value); toast(ch ? `Course list updated: ${listLabel()}.` : `Course list is up to date (${listLabel()}).`);
    });
  }
  /* Your own Google Sheet of scorecards. Its courses show in Find a course with the shared list. The last
     copy read stays on the device for when there's no signal. The link is never in a backup or in sync. */
  const MYKEY = KEY + '.sheet';
  let mySheet = (() => { try { const d = JSON.parse(localStorage.getItem(MYKEY)); if (d && d.id && openSaved(d)) return d; } catch (e) {} return null; })();
  const saveMySheet = () => { try { if (mySheet) localStorage.setItem(MYKEY, JSON.stringify(toSave(mySheet))); else localStorage.removeItem(MYKEY); } catch (e) { toast('Could not save on this device.'); } };
  // Every course to pick from, each once: courses.json, your own sheet, then the course list's sheet. Ids come from the
  // names, so a course in both sheets (or the same sheet connected by hand) shows as yours.
  const listed = () => { const own = mySheet ? shared.courses.concat(mySheet.courses) : shared.courses, have = new Set(own.map(c => c.id)); return own.concat(site.courses.filter(c => !have.has(c.id))); };
  const fromAnySheet = id => /^gs-/.test(id || '');
  const inSheet = id => fromAnySheet(id) && (!!mySheet && mySheet.courses.some(c => c.id === id) || !site.courses.some(c => c.id === id));
  const nCourses = n => `${n} course${n === 1 ? '' : 's'}`;
  let sheetBusy = null, sheetScript = '';
  function loadSheet(id = mySheet && mySheet.id, fresh) {
    if (!id) return Promise.resolve(false);
    if (sheetBusy) return sheetBusy;
    sheetBusy = readOnce(id, fresh).then(d => {
      const before = mySheet && mySheet.id === id ? listSig(mySheet) : '';
      mySheet = { id, title: d.title, courses: d.courses, raw: d.raw, skipped: d.skipped, fetched: Date.now() }; putCards(mySheet); saveMySheet();
      followLists(); drawOpen();
      return listSig(d) !== before;
    }).finally(() => { sheetBusy = null; });
    return sheetBusy;
  }
  const sheetFail = e => e && e.told ? e.message : 'Couldn\'t reach your Google Sheet. Check your connection.';
  const sheetAge = () => { const m = Math.round((Date.now() - mySheet.fetched) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' hr ago' : 'on ' + new Date(mySheet.fetched).toLocaleDateString(); };
  const sheetBar = () => `<div class="sheetbar"><span class="t"><b>${mySheet ? esc(mySheet.title) : 'Your own course sheet'}</b><span>${mySheet ? `Google Sheet · ${nCourses(mySheet.courses.length)} · read ${sheetAge()}` : 'Keep scorecards in a Google Sheet and pick from it here.'}</span></span><button class="btn small" data-act="mySheet">${mySheet ? 'Add or update' : 'Connect a Google Sheet'}</button></div>`;
  function sheetSheet() {
    if (!sheetScript) fetch('sheet-script.js').then(r => r.ok ? r.text() : '').then(t => { sheetScript = t; }).catch(() => {});
    if (mySheet) {
      sheet(`<h2>Your course sheet</h2>
        <p class="sub"><b>${esc(mySheet.title)}</b> · ${nCourses(mySheet.courses.length)}, read ${sheetAge()}. They show in Find a course, and stay on this device for when there's no signal.</p>
        ${mySheet.skipped && mySheet.skipped.length ? `<div class="checknotes" role="note"><b>${nCourses(mySheet.skipped.length)} left out. Fix in the sheet, then tap Read it again:</b><ul>${mySheet.skipped.slice(0, 8).map(s => `<li>${esc(s.name)}: ${esc(s.why)}</li>`).join('')}</ul></div>` : ''}
        <button class="btn wide" data-act="sheetRead">Read it again</button>
        ${mySheet.raw ? '' : `<details class="more"><summary>Make it load faster</summary><p class="sub">Your sheet has an older script, which sends every scorecard each time. The new one sends a short list first. Your link stays the same.</p>
          <div class="row"><button class="btn small" data-act="sheetScript">Copy the new script</button></div>
          <ol class="steps"><li>In the sheet, open <b>Extensions</b>, then <b>Apps Script</b>.</li><li>Delete what's there, paste the new script and save.</li><li>Click <b>Deploy</b>, then <b>Manage deployments</b>. Click the pencil.</li><li>Under <b>Version</b>, choose <b>New version</b>, then click <b>Deploy</b>.</li><li>Come back here and tap <b>Read it again</b>.</li></ol></details>`}
        <p class="note" id="msMsg" role="status"></p>
        <h3>Add courses to the sheet</h3>
        <label class="field"><span>1. Which courses? Add the city and state.</span><textarea id="msNames" rows="3" placeholder="Papago, Phoenix AZ&#10;Pole Creek, Tabernash CO"></textarea></label>
        <div class="row"><button class="btn pri" data-act="sheetAsk">Copy the request</button><a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude</a></div>
        <p class="note">2. Paste the request into Claude. It finds the scorecards and gives you rows to copy.<br>3. Paste the rows at the bottom of the Scorecards and Courses tabs. Check them against the real card.<br>4. Come back here and tap <b>Read it again</b>.</p>
        <div class="row" style="margin-top:18px"><button class="btn danger" data-act="sheetOff">Disconnect</button><span class="spacer"></span><button class="btn pri" data-act="close">Done</button></div>`);
      return;
    }
    sheet(`<h2>Connect a Google Sheet</h2>
      <p class="sub">Keep your courses in one sheet, add to it any time, and every course in it shows in Find a course. Setting up takes about 5 minutes on a computer, once. The sheet itself stays private.</p>
      <h3>1. The sheet</h3>
      <p>In Google Sheets, name one tab <b>Scorecards</b> and another <b>Courses</b>. Paste the headings into row 1 of each. A Golf Trip Planner sheet already has both.</p>
      <div class="row"><button class="btn small" data-act="sheetHeads" data-v="cards">Copy Scorecards headings</button><button class="btn small" data-act="sheetHeads" data-v="courses">Copy Courses headings</button></div>
      <p class="note">Each course gets a line for Par, a line for Handicap and a line for each tee, with the course's name on every line.</p>
      <h3>2. The script</h3>
      <div class="row"><button class="btn small" data-act="sheetScript">Copy the script</button></div>
      <ol class="steps"><li>In the sheet, open <b>Extensions</b>, then <b>Apps Script</b>.</li><li>Delete what's there, paste the script and save.</li><li>Click <b>Deploy</b>, then <b>New deployment</b>. Click the gear and choose <b>Web app</b>.</li><li>Set <b>Execute as</b> to <b>Me</b> and <b>Who has access</b> to <b>Anyone</b>.</li><li>Click <b>Deploy</b> and allow access. Google warns that it hasn't checked the app, because the script is your own copy. Choose <b>Advanced</b>, then continue.</li><li>Copy the link under <b>Web app</b>, which ends in <b>/exec</b>. Don't use the one under <b>Library</b>.</li></ol>
      <p class="note">If the sheet already has a script, such as a Golf Trip Planner one, don't replace it. Make a copy of the sheet for your courses.</p>
      <h3>3. The link</h3>
      <label class="field"><span>Web app link</span><input id="msLink" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <p class="note" id="msMsg" role="status">Use the same link on your other devices. Anyone who has it can read these two tabs, but can't change them.</p>
      <div class="row end"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="sheetConnect">Connect</button></div>`);
  }
  function sheetRead(b, id) {
    const say = (m, bad) => { const p = $('#msMsg'); if (p) { p.textContent = m; p.classList.toggle('warn', !!bad); if (bad) p.scrollIntoView({ block: 'nearest' }); } };
    b.disabled = true; say('Reading the sheet…');
    const first = !mySheet;
    return loadSheet(id || undefined, true).then(ch => { if ($('#msMsg')) sheetSheet(); if (view === 'courses') renderCourses();
      toast(first ? `Connected. ${nCourses(mySheet.courses.length)} ready in Find a course.` : ch ? `Updated: ${nCourses(mySheet.courses.length)}.` : `No changes (${nCourses(mySheet.courses.length)}).`); },
    e => { b.disabled = false; say(sheetFail(e), true); });
  }
  const copyText = (text, done) => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(done), () => {
    const t = document.createElement('textarea'); t.value = text; ($('#sheet .panel') || document.body).appendChild(t); t.select();
    const worked = document.execCommand('copy'); t.remove(); toast(worked ? done : 'This browser didn\'t allow copying.');
  });

  // Tee names: the standard ones, plus custom tees the admin added to the course list
  // (published in courses.json as customTees, so they show on every device), plus any
  // custom tee added on this admin device and not published yet.
  const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  function allTees() {
    const out = TEES.slice();
    const add = n => { n = String(n || '').trim(); if (n && !out.some(x => sameName(x, n))) out.push(n); };
    (shared.customTees || []).forEach(add);
    if (typeof adm !== 'undefined') { ((adm.base && adm.base.customTees) || []).forEach(add); (adm.customTees || []).forEach(add); }
    return out;
  }
  const RADII = [5, 10, 25, 50, 100];
  const radius = () => (RADII.includes(settings.radius) ? settings.radius : 10);
  // Each tee as a colored dot with its name, so a white tee doesn't look like an empty circle.
  const teeDots = tees => tees.length ? `<span class="teedots">${tees.map(t => `<em><i style="background:${teeColor(t.name)}" aria-hidden="true"></i>${esc(t.name || 'Tees')}</em>`).join('')}</span>` : '';
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fmtMi = d => d == null ? '' : d < 10 ? d.toFixed(1) + ' mi' : Math.round(d) + ' mi';

  /* Find a course: search, and the same list as the Scorecard tab (courseList). */
  // Courses that aren't in the list can be looked up online, only when the player taps the button.
  let ogl = { key: '', busy: false, err: '', rows: null }, oglOpen = null, oglBusy = null;
  const oglData = {};
  let findQ = '', findPos = null, findErr = null, findWait = false, findThen = null, findOpen = null;
  function findSheet(then) {
    findThen = then || null; findOpen = null; oglOpen = null; pick.fc.all = false;
    sheet(`<h2>Find a course</h2>
      <label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="fcQ" type="search" placeholder="Search name, city or state" autocomplete="off" enterkeyhint="search" value="${esc(findQ)}" aria-label="Search courses"></label>
      <div id="fcList" class="findlist"></div>
      <p class="note listinfo">Course list: <span id="fcInfo">${listLabel()}</span> · <button class="inlink" data-act="reloadCourses">Reload</button></p>
      ${SITE_SHEET ? `<p class="note oglcredit">Course locations: <a href="${GC.OGL.site}" target="_blank" rel="noopener">${GC.OGL.credit}</a></p>` : ''}
      ${sheetBar()}
      <div class="row end"><button class="btn" data-act="newCourseFromFind">+ Add by hand</button><button class="btn pri" data-act="close">Done</button></div>`);
    $('#fcQ').addEventListener('input', e => { findQ = e.target.value; pick.fc.st.q = 'All'; findOpen = null; oglOpen = null; drawFind(); });
    drawFind();
    if (pick.fc.near) locate();
    if (mySheet && Date.now() - mySheet.fetched > 6e4) loadSheet().catch(() => {});   // no signal: the saved copy is used
    if (siteStale(36e5)) loadSite().catch(() => {});
    if (Date.now() - shared.fetched > 36e5) loadList().then(drawOpen, () => {});
  }
  function locate() {
    if (findPos && Date.now() - findPos.t < 5 * 6e4) return;
    if (!navigator.geolocation) { findErr = 'This browser can\'t share your location, so here is every course.'; drawLists(); return; }
    findErr = null; findWait = true; drawLists();
    navigator.geolocation.getCurrentPosition(p => { findWait = false; findPos = { lat: p.coords.latitude, lon: p.coords.longitude, t: Date.now() }; drawLists(); },
      e => { findWait = false; findErr = e.code === 1 ? 'Location is off for this site, so here is every course. ' + locationHow() : 'Couldn\'t find where you are, so here is every course.'; drawLists(); },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
  }
  function drawFind() {
    const el = $('#fcList'); if (!el) return;
    $('#fcInfo') && ($('#fcInfo').textContent = listLabel());
    const q = findQ.trim(), mine = new Set(db.courses.filter(c => c.src).map(c => c.src.id));
    const tees = c => `<span class="label">Which tees do you play?</span>${c.tees.map(t => { const y = teeYards(t); return `<button data-act="findTee" data-c="${esc(c.id)}" data-t="${esc(t.name)}"><i style="background:${teeColor(t.name)}"></i><b>${esc(t.name)}</b><span>${[y && y.toLocaleString() + ' yds', t.rating && t.slope && t.rating + ' / ' + t.slope].filter(Boolean).join(' · ')}</span></button>`; }).join('')}`;
    let html;
    if (!listed().length) html = `<p class="sub">${siteBusy ? 'Loading the course list…' : listLoaded() ? 'The course list has no courses yet.' : siteFailed ? 'The course list didn\'t load.' : 'The course list hasn\'t loaded yet.'} ${siteBusy ? 'Or look online below' : listLoaded() ? 'Look online below' : 'Tap Reload, look online below'}, or add your course by hand.</p>`;
    else {
      const l = courseList('fc', listed(), findQ, (g, c) => {
        const open = g.all.find(x => x.id === findOpen);
        return { act: 'findPick', c: (open || c).id, on: !!open, attr: `aria-expanded="${!!open}"`,
          badges: (g.all.some(x => inSheet(x.id)) ? '<span class="badge ed">SHEET</span>' : '') + (g.all.some(x => mine.has(x.id)) ? '<span class="badge in">ADDED</span>' : ''),
          open: open ? `<div class="teepick" role="group" aria-label="Which tees">${g.nines ? `<span class="label">Which nines?</span><div class="chips">${g.all.map(x => `<button data-act="findNines" data-c="${esc(x.id)}" aria-pressed="${x === open}">${esc(nineOf(x).nines)}</button>`).join('')}</div>` : ''}${tees(open)}</div>` : '' };
      }, `<p class="sub">No course matches “${esc(q)}”. Try fewer letters, or add it by hand.</p>`);
      html = l.ctl + l.body;
    }
    el.innerHTML = html + oglPanel();
  }
  /* Online search (OpenGolfAPI): the button, its results, and "check before you save". */
  const oglCredit = () => `<p class="note oglcredit"><a href="${GC.OGL.site}" target="_blank" rel="noopener">${GC.OGL.credit}</a></p>`;
  // What a tap on the button would look up now: the typed name, or the area around you. Null when there is nothing to send.
  function oglWant() {
    const q = findQ.trim();
    if (q) return q.length >= 3 ? { key: 'q:' + fold(q), q, pos: findPos, radius: radius() } : null;
    return pick.fc.near && findPos ? { key: `near:${findPos.t}:${radius()}`, pos: findPos, radius: radius() } : null;
  }
  function oglPanel() {
    const w = oglWant(), q = findQ.trim(), mine = new Set(db.courses.map(c => c.og).filter(Boolean));
    let h = '<div class="ogl"><span class="label">Search online</span>';
    if (!w) return h + `<p class="sub">${q ? 'Type at least 3 letters of the name.' : pick.fc.near && findWait ? 'Finding where you are…' : 'Type part of the course name above to look it up online.'}</p></div>`;
    if (ogl.key !== w.key || ogl.err) h += `<button class="btn wide" data-act="oglSearch" ${ogl.busy ? 'disabled' : ''}>${ogl.busy ? 'Looking…' : w.q ? `Search online for “${esc(w.q)}”` : `Look online near me · ${radius()} mi`}</button>
      ${ogl.err && ogl.key === w.key ? `<p class="warn">${esc(ogl.err)}</p>` : ''}
      <p class="note">Asks OpenGolfAPI, a free course database. ${w.q ? 'It gets what you typed, not your location.' : 'It gets your rough location (rounded to about a mile).'}</p>`;
    else {
      h += `<p class="note findhead">${ogl.rows.length} found online${w.q ? '' : ` within ${radius()} miles`}</p>`;
      if (!ogl.rows.length) h += `<p class="sub">${w.q ? 'Try fewer words or just the club\'s name.' : 'Search by name, or change the distance in ⋯ → Settings.'}</p>`;
      h += `<div class="list">${ogl.rows.map(c => { const open = oglOpen === c.id, x = oglData[c.id]; return `<div class="fitem${open ? ' open' : ''}"><button class="item" data-act="oglPick" data-c="${esc(c.id)}" aria-expanded="${open}">
        <span class="t"><b>${esc(c.name)}</b><span>${esc([[c.city, c.state].filter(Boolean).join(', '), c.holes && c.holes + ' holes', c.par && 'par ' + c.par].filter(Boolean).join(' · '))}</span></span>
        ${mine.has(c.id) ? '<span class="badge in">ADDED</span>' : ''}${c.d != null ? `<span class="dist">${fmtMi(c.d)}</span>` : ''}<span class="chev" aria-hidden="true">${oglBusy === c.id ? '…' : '›'}</span></button>
        ${open && x ? `<div class="teepick" role="group" aria-label="Which tees"><span class="label">Which tees do you play?</span>${x.tees.map((t, i) => `<button data-act="oglTee" data-c="${esc(c.id)}" data-i="${i}"><i style="background:${teeColor(t.name)}"></i><b>${esc(t.name || 'Tees')}${t.women ? ' (women)' : ''}</b><span>${[t.total && t.total.toLocaleString() + ' yds', t.rating && t.slope && t.rating + ' / ' + t.slope].filter(Boolean).join(' · ')}</span></button>`).join('')}</div>` : ''}</div>`; }).join('')}</div>${oglCredit()}`;
    }
    return h + '</div>';
  }
  const oglFail = e => e && e.limit ? 'Today\'s free lookups are used up on this connection. Try again tomorrow, or add the course by hand.' : 'Couldn\'t reach the online course database. Check your connection, or add the course by hand.';
  function oglRun() {
    const w = oglWant(); if (!w || ogl.busy) return;
    ogl = { key: '', busy: true, err: '', rows: null }; oglOpen = null; drawFind();
    GC.oglSearch(w).then(rows => { ogl = { key: w.key, busy: false, err: '', rows }; }, e => { ogl = { key: w.key, busy: false, err: oglFail(e), rows: null }; }).then(drawFind);
  }
  function oglPick(id) {
    const row = ogl.rows && ogl.rows.find(c => c.id === id); if (!row || oglBusy) return;
    if (oglOpen === id) { oglOpen = null; drawFind(); return; }
    const show = () => { const x = oglData[id]; if (x.tees.length === 1) oglReview(id, 0); else { oglOpen = id; drawFind(); } };
    if (oglData[id]) { show(); return; }
    oglBusy = id; drawFind();
    GC.oglDetails(row).then(x => { oglBusy = null; oglData[id] = x; if ($('#fcList')) show(); }, e => { oglBusy = null; drawFind(); toast(oglFail(e)); });
  }
  // The normal course form, filled in, with what to check at the top. Nothing is saved until Save course.
  function oglReview(id, i) {
    const x = oglData[id], d = GC.oglDraft(x, x.tees[i]), then = findThen; findThen = null;
    courseEditor(null, then ? c => then(c.id) : null);
    draft = d.course; draftNotes = d.notes;
    $('#sheet h2').textContent = 'Check the course';
    drawCourseForm();
  }
  function checkNotes() {
    return `<div class="checknotes" role="note"><b>Check this against the scorecard before you save.</b> Online details can be wrong.
      ${draftNotes.length ? `<ul>${draftNotes.map(n => `<li class="${n.k}">${esc(n.m)}</li>`).join('')}</ul>` : ''}${oglCredit()}</div>`;
  }
  function addFromList(id, tee) {
    const sc = listed().find(c => c.id === id); if (!sc) return;
    if (sc.slim) {
      const at = $('#fcList'); toast('Getting the scorecard…');
      wantCards([sc], true).then(() => { if ($('#fcList') !== at) return; const c = listed().find(x => x.id === id); if (c && !c.slim) addFromList(id, tee); else toast('Couldn\'t get that scorecard. Check your connection, then try again.'); });
      return;
    }
    const lc = GC.toLocal(sc, tee);
    if (!course(lc.id)) { db.courses.push({ ...lc, updated: Date.now() }); save(); }
    closeSheet();
    toast(`${sc.name}${lc.tees ? ' (' + lc.tees + ' tees)' : ''} is in your courses.`);
    const then = findThen; findThen = null;
    if (then) then(lc.id); else if (view === 'courses') renderCourses();
  }

  /* ---------- Course list admin ----------
     Whoever keeps the list edits it here and publishes it to GitHub, like the Mahjong card
     editor did: a fine-grained token (Contents: read and write on apexfoundryworks/site)
     saved on this device only. Unpublished changes are kept on the device until published. */
  const AKEY = KEY + '.admin';
  let adm = (() => { const d = { token: '', changes: {}, base: null }; try { return Object.assign(d, JSON.parse(localStorage.getItem(AKEY)) || {}); } catch (e) { return d; } })();
  const saveAdm = () => { try { localStorage.setItem(AKEY, JSON.stringify(adm)); } catch (e) { toast('Could not save on this device.'); } };
  const isAdmin = () => !!adm.token;
  // A course picked from the shared list follows that list, so par is locked there:
  // players can fix it for this round only, admins jump to the course list editor.
  const fromList = r => { const { c } = holeCourse(r, r.holes[r.cur]); return c && c.src ? c : null; };
  function holeEditBtn(r) {
    if (!fromList(r)) return '<button class="btn small" data-act="editHole">Edit par</button>';
    const own = inSheet(fromList(r).src.id);
    return `<span class="lockpar" title="Par comes from ${own ? 'your Google Sheet' : 'the shared course list'}">🔒 From ${own ? 'your sheet' : 'the course list'}</span>${isAdmin() && !fromAnySheet(fromList(r).src.id)
      ? '<button class="btn small" data-act="editInList">Edit in course list</button>'
      : '<button class="btn small" data-act="editHole">Fix this round</button>'}`;
  }
  function editInList(r) {
    const c = fromList(r); if (!c) return;
    admLeave(); admOpen(c.src.id);
    if (!admEd) { toast('That course isn\'t in the course list any more.'); return; }
    admTee = Math.max(0, admEd.tees.findIndex(t => sameName(t.name, c.src.tee)));
    const { i } = holeCourse(r, r.holes[r.cur]);
    go('admin');
    const f = $(`[data-hf="par"][data-i="${i}"]`);
    if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); f.select(); }
  }
  let admSel = null, admEd = null, admQ = '', admF = 'all', admTee = 0, admNote = '', admLoading = false, admErr = '';
  const admBase = () => (adm.base ? adm.base.courses : shared.courses);
  function admRows() {
    const base = admBase(), ch = adm.changes;
    const rows = base.filter(c => ch[c.id] !== null).map(c => ch[c.id] ? { c: ch[c.id], st: 'ed' } : { c, st: '' });
    Object.keys(ch).forEach(id => { if (ch[id] && !base.some(c => c.id === id)) rows.push({ c: ch[id], st: 'new' }); });
    return rows.sort((a, b) => (a.c.name ? 1 : 0) - (b.c.name ? 1 : 0) || a.c.name.localeCompare(b.c.name));
  }
  function admCounts() {
    const base = admBase(), ids = Object.keys(adm.changes);
    const del = ids.filter(id => adm.changes[id] === null).length, add = ids.filter(id => adm.changes[id] && !base.some(c => c.id === id)).length;
    return { n: ids.length, add, del, ed: ids.length - add - del };
  }
  function admRefresh() {
    if (!isAdmin() || admLoading) return;
    admLoading = true; admErr = '';
    GC.github(adm.token).read().then(f => {
      const d = f.text ? JSON.parse(f.text) : { courses: [] };
      if (!GC.validList(d)) throw new Error('golf/courses.json on GitHub isn\'t a course list.');
      adm.base = { sha: f.sha, version: d.version || null, customTees: Array.isArray(d.customTees) ? d.customTees : [], courses: d.courses, at: Date.now() };
      // Drop changes that now match GitHub (someone published the same thing).
      Object.keys(adm.changes).forEach(id => { const b = d.courses.find(c => c.id === id), ch = adm.changes[id]; if ((ch === null && !b && !/^new-/.test(id)) || (ch && b && GC.same(b, ch))) delete adm.changes[id]; });
      saveAdm();
    }).catch(e => { admErr = e.message || String(e); }).finally(() => { admLoading = false; if (view === 'admin') { drawAdmTop(); drawAdmList(); } });
  }
  function renderAdmin() {
    const el = $('#admin');
    if (!isAdmin()) { el.innerHTML = emptyState('Course list admin', 'To edit the course list everyone picks from, paste a GitHub token in ⋯ → Settings → Course list admin.', '<button class="btn pri" data-act="settings">Open Settings</button>'); return; }
    el.innerHTML = `<div id="admTop"></div><div class="adm${admSel ? ' editing' : ''}">
      <div class="admside"><div class="row admhead"><div><div class="eyebrow">Shared with every Golf Stats user</div><h1>Course list <span class="admtag">ADMIN</span></h1></div><span class="spacer"></span><button class="btn small pri" data-act="admNew">+ New course</button></div>
        <div id="admStatus"></div>
        <label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="admQ" type="search" placeholder="Search name, city or state" autocomplete="off" value="${esc(admQ)}" aria-label="Search the course list"></label>
        <div id="admList"></div></div>
      <div class="admed" id="admEd"></div></div>`;
    $('#admQ').addEventListener('input', e => { admQ = e.target.value; drawAdmList(); });
    drawAdmTop(); drawAdmList(); drawAdmEd();
    if (!adm.base || Date.now() - (adm.base.at || 0) > 6e4) admRefresh();
  }
  function drawAdmTop() {
    const el = $('#admTop'); if (!el) return;
    const k = admCounts();
    const status = `<div class="admstatus"><span class="dot${admErr ? ' bad' : ''}"></span><span>${admErr ? esc(admErr) : admLoading ? 'Checking GitHub…' : adm.base ? `On GitHub: ${adm.base.courses.length} course${adm.base.courses.length === 1 ? '' : 's'}${adm.base.version ? ', published ' + fmtDate(adm.base.version.slice(0, 10)) : ''}` : 'Not read from GitHub yet'}</span><button class="inlink" data-act="admReload">Reload from GitHub</button></div>`;
    el.innerHTML = k.n ? `<div class="pubbar" role="region" aria-label="Unpublished changes"><div class="t"><b>${k.n} change${k.n === 1 ? '' : 's'}<span class="onlywide2"> not published</span></b><span>${[k.add && k.add + ' new', k.ed && k.ed + ' edited', k.del && k.del + ' deleted'].filter(Boolean).join(', ')}</span></div><button class="btn small ghost onlywide2" data-act="admDiscard">Discard</button><button class="btn small" data-act="admReview">Review &amp; publish</button></div>` : '';
    const st = $('#admStatus'); if (st) st.innerHTML = status;
  }
  function drawAdmList() {
    const el = $('#admList'); if (!el) return;
    const all = admRows(), words = fold(admQ).split(/\s+/).filter(Boolean);
    const fix = all.filter(r => GC.needsFix(GC.clean(r.c))), chg = all.filter(r => r.st);
    let rows = admF === 'changed' ? chg : admF === 'fix' ? fix : all;
    if (words.length) rows = rows.filter(({ c }) => { const h = fold([c.name, c.city, c.state].join(' ')); return words.every(w => h.includes(w)); });
    const del = Object.keys(adm.changes).filter(id => adm.changes[id] === null).map(id => admBase().find(c => c.id === id)).filter(Boolean);
    el.innerHTML = `<div class="chips admf" role="group" aria-label="Show"><button data-act="admF" data-v="all" aria-pressed="${admF === 'all'}">All ${all.length}</button><button data-act="admF" data-v="changed" aria-pressed="${admF === 'changed'}">Changed ${chg.length + del.length}</button><button data-act="admF" data-v="fix" aria-pressed="${admF === 'fix'}">Needs fixing ${fix.length}</button></div>
      <div class="list">${rows.map(({ c, st }) => { const p = GC.check(GC.clean(c)), err = p.some(x => x.k === 'err'), noLoc = p.some(x => x.fix);
        return `<button class="item${admSel === c.id ? ' sel' : ''}" data-act="admOpen" data-c="${esc(c.id)}"><span class="t"><b>${c.name ? esc(c.name) : '<i class="muted">New course</i>'}</b><span>${[c.city, c.state].filter(Boolean).length ? esc([c.city, c.state].filter(Boolean).join(', ')) + ' · ' : ''}${c.holes} holes</span>${teeDots(c.tees)}
          <span class="badges">${err ? '<span class="badge fix">FIX</span>' : noLoc ? '<span class="badge fix">NO LOCATION</span>' : ''}${st === 'new' ? '<span class="badge new">NEW</span>' : st === 'ed' ? '<span class="badge ed">EDITED</span>' : ''}</span></span><span class="chev" aria-hidden="true">›</span></button>`; }).join('')}
      ${admF !== 'fix' ? del.map(c => `<div class="item gone"><span class="t"><b>${esc(c.name)}</b><span>Will be deleted when you publish</span></span><button class="btn small" data-act="admUndel" data-c="${esc(c.id)}">Undo</button></div>`).join('') : ''}</div>
      ${!all.length && !del.length ? `<p class="sub" style="margin-top:12px">${admLoading ? 'Loading…' : 'No courses yet. Tap + New course, paste the scorecard, and publish.'}</p>` : !rows.length ? '<p class="sub" style="margin-top:12px">Nothing here.</p>' : ''}`;
  }
  function admOpen(id) {
    const row = admRows().find(r => r.c.id === id);
    if (!row) { admSel = null; admEd = null; return; }
    admSel = id; admEd = GC.resize(JSON.parse(JSON.stringify(row.c)), row.c.holes === 9 ? 9 : 18);
    if (!admEd.tees.length) admEd.tees.push({ name: 'White', rating: null, slope: null, yards: Array(admEd.holes).fill(null) });
    admTee = 0;
  }
  function admCommit() {
    if (!admEd) return;
    const b = admBase().find(c => c.id === admEd.id);
    if (b && GC.same(b, admEd)) delete adm.changes[admEd.id]; else adm.changes[admEd.id] = GC.clean(admEd);
    saveAdm(); drawAdmTop(); drawAdmList(); drawAdmChecks();
  }
  const ainp = (k, v, ph, extra = '') => `<input data-af="${k}" value="${esc(v == null ? '' : v)}" placeholder="${ph}" autocomplete="off" ${extra}>`;
  function drawAdmEd() {
    const el = $('#admEd'); if (!el) return;
    $('.adm') && $('.adm').classList.toggle('editing', !!admSel);
    if (!admEd) { el.innerHTML = `<div class="card admpick"><h2>Pick a course</h2><p class="sub">Choose one on the left to edit it, or tap <b>+ New course</b>. Paste the scorecard to fill it in fast.</p></div>`; return; }
    const c = admEd, n = c.holes, isNew = !admBase().some(x => x.id === c.id), t = c.tees[admTee] || c.tees[0];
    const loc = c.lat != null && c.lon != null;
    el.innerHTML = `<div class="admgrid">
      <div class="card"><div class="row" style="align-items:flex-start"><button class="btn small back onlynarrow" data-act="admBack" aria-label="Back to the list">‹ List</button><div style="min-width:0;flex:1"><div class="eyebrow">${isNew ? 'New course' : adm.changes[c.id] ? 'Edited, not published' : 'Published'}</div><h2 class="admname">${c.name ? esc(c.name) : 'New course'}</h2></div><button class="btn small pri" data-act="admDone">Done</button></div>
        <label class="field"><span>Course name</span>${ainp('name', c.name, 'e.g. Riverdale Dunes')}</label>
        <div class="fields3"><label class="field"><span>City</span>${ainp('city', c.city, 'Town')}</label><label class="field"><span>State</span>${ainp('state', c.state, 'CO', 'maxlength="3" autocapitalize="characters"')}</label>
          <label class="field"><span>Holes</span><select data-af="holes"><option ${n === 18 ? 'selected' : ''}>18</option><option ${n === 9 ? 'selected' : ''}>9</option></select></label></div>
        <span class="label">Clubhouse location (for Near me)</span>
        <div class="locbox"><div class="fields2"><label class="field"><span>Latitude</span>${ainp('lat', c.lat, '39.95000', 'inputmode="decimal"')}</label><label class="field"><span>Longitude</span>${ainp('lon', c.lon, '-104.84000', 'inputmode="decimal"')}</label></div>
          <div class="row"><button class="btn small" data-act="admHere">📍 Use my location</button><input id="admMap" class="maplink" placeholder="Or paste a map link" autocomplete="off" aria-label="Paste a Google or Apple Maps link"></div>
          <p class="note" id="admLocMsg">${loc ? `<a href="https://maps.apple.com/?ll=${c.lat},${c.lon}&q=${encodeURIComponent(c.name || 'Course')}" target="_blank" rel="noopener">Check it on a map</a>` : 'At the clubhouse? Tap Use my location. Or share the course from Google Maps or Apple Maps and paste the link.'}</p></div>
        <div class="row" style="margin-top:14px"><span class="label" style="margin:0;flex:1">Tees</span><button class="btn small" data-act="admAddTee">+ Add tee</button></div>
        <div class="teeedit">${c.tees.map((x, i) => { const names = allTees(); if (x.name && !names.some(n => sameName(n, x.name))) names.push(x.name);
          return `<div class="teerow${i === admTee ? ' on' : ''}"><i style="background:${teeColor(x.name)}"></i>
          <select class="tname" data-tf="name" data-ti="${i}" aria-label="Tee name">${x.name ? '' : '<option value="" selected>Pick tees</option>'}${names.map(n => `<option ${sameName(n, x.name) ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="__custom">+ Custom tee…</option></select>
          <button class="x" data-act="admDelTee" data-ti="${i}" aria-label="Remove ${esc(x.name)} tees">×</button>
          <label class="tf r"><span>Rating</span><input data-tf="rating" data-ti="${i}" value="${x.rating ?? ''}" inputmode="decimal" placeholder="71.2" aria-label="${esc(x.name)} rating"></label>
          <label class="tf s"><span>Slope</span><input data-tf="slope" data-ti="${i}" value="${x.slope ?? ''}" inputmode="numeric" placeholder="128" aria-label="${esc(x.name)} slope"></label></div>`; }).join('')}</div>
      </div>
      <div class="card"><span class="label" style="margin-top:0">Paste the scorecard</span>
        <textarea id="admPaste" rows="6" placeholder="Copy the scorecard from the course website, or type it. One row per tee, e.g.&#10;Blue 402 365 158 512 …&#10;Par 4 4 3 5 …&#10;Handicap 7 1 15 11 …&#10;Blue rating 71.2 slope 128"></textarea>
        <button class="btn small" data-act="admPaste">Fill from text</button>
        <p class="note" id="admFound">Rows for each tee color, Par and Handicap are read. Front and back nine on separate rows is fine, and totals are skipped.</p>
      </div>
      <div class="card admholes"><div class="row"><span class="label" style="margin:0;flex:1">Holes · yards for</span><div class="chips teetabs" role="group" aria-label="Yards for which tees">${c.tees.map((x, i) => `<button data-act="admTee" data-ti="${i}" aria-pressed="${i === admTee}">${esc(x.name || 'Tee ' + (i + 1))}</button>`).join('')}</div></div>
        <div class="hgrid">${[0, 9].filter(s => s < n).map(s => `<table class="holes-edit"><thead><tr><th>#</th><th>Par</th><th>Hcp</th><th>${esc(t ? t.name : '')} yds</th></tr></thead><tbody>
          ${c.par.slice(s, s + 9).map((p, j) => { const i = s + j; return `<tr><td>${i + 1}</td><td><input data-hf="par" data-i="${i}" value="${p ?? ''}" inputmode="numeric" aria-label="Hole ${i + 1} par"></td><td><input data-hf="hcp" data-i="${i}" value="${c.hcp[i] ?? ''}" inputmode="numeric" aria-label="Hole ${i + 1} handicap"></td><td><input data-hf="yds" data-i="${i}" value="${t && t.yards[i] != null ? t.yards[i] : ''}" inputmode="numeric" aria-label="Hole ${i + 1} yards"></td></tr>`; }).join('')}
          <tr class="tot"><td></td><td>${c.par.slice(s, s + 9).reduce((a, b) => a + (b || 0), 0)}</td><td></td><td>${t ? t.yards.slice(s, s + 9).reduce((a, b) => a + (b || 0), 0) || '' : ''}</td></tr></tbody></table>`).join('')}</div>
        <div id="admChecks" class="checks"></div>
        <div class="row" style="margin-top:14px"><button class="btn danger" data-act="admDel">Delete course</button>${adm.changes[c.id] && !isNew ? '<button class="btn" data-act="admRevert">Undo my changes</button>' : ''}<span class="spacer"></span><button class="btn pri" data-act="admDone">Done</button></div>
      </div></div>`;
    $('#admMap').addEventListener('input', e => { const p = GC.parseLatLon(e.target.value); if (p) { admEd.lat = p.lat; admEd.lon = p.lon; admCommit(); drawAdmEd(); toast('Location set from the link.'); } else if (e.target.value.trim()) $('#admLocMsg').textContent = 'No coordinates in that link yet. In Google Maps, open the course and share it; in Apple Maps, tap Share → Copy Link.'; });
    drawAdmChecks();
  }
  function drawAdmChecks() {
    const el = $('#admChecks'); if (!el || !admEd) return;
    el.innerHTML = GC.check(GC.clean(admEd)).map(p => `<div class="${p.k}"><b>${p.k === 'ok' ? '✓' : '!'}</b> ${esc(p.m)}</div>`).join('');
    const h = $('.admname'); if (h) h.textContent = admEd.name || 'New course';
  }
  // Typing in the editor: keep the course up to date without redrawing (so the keyboard stays put).
  function admInput(t) {
    if (!admEd) return;
    const nv = v => { const x = parseFloat(v); return isFinite(x) ? x : null; };
    if (t.dataset.af) {
      const k = t.dataset.af;
      if (k === 'holes') { GC.resize(admEd, +t.value); admCommit(); drawAdmEd(); return; }
      admEd[k] = k === 'lat' || k === 'lon' ? nv(t.value) : t.value;
    } else if (t.dataset.tf) {
      const x = admEd.tees[+t.dataset.ti]; if (!x) return;
      if (t.dataset.tf === 'name' && t.value === '__custom') { t.value = x.name; customTeeSheet(+t.dataset.ti); return; }
      x[t.dataset.tf] = t.dataset.tf === 'name' ? t.value : nv(t.value);
      if (t.dataset.tf === 'name') { const dot = t.parentNode.querySelector('i'); if (dot) dot.style.background = teeColor(t.value); }
    } else if (t.dataset.hf) {
      const i = +t.dataset.i, v = nv(t.value), f = t.dataset.hf;
      if (f === 'par') admEd.par[i] = v; else if (f === 'hcp') admEd.hcp[i] = v; else if (admEd.tees[admTee]) admEd.tees[admTee].yards[i] = v;
    } else return;
    admCommit();
  }
  function admLeave() {
    if (admEd && /^new-/.test(admEd.id) && !admEd.name.trim() && !admEd.par.some((p, i) => p !== GC.blankCourse('').par[i]) && !admEd.tees.some(t => t.yards.some(Boolean))) delete adm.changes[admEd.id];
    saveAdm(); admSel = null; admEd = null;
  }
  function admReview() {
    const base = admBase(), ids = Object.keys(adm.changes);
    if (!ids.length) { toast('Nothing to publish.'); return; }
    const bad = ids.filter(id => adm.changes[id] && GC.hasErrors(GC.clean(adm.changes[id])));
    const items = ids.map(id => { const ch = adm.changes[id], b = base.find(c => c.id === id);
      if (ch === null) return `<div class="diff"><span class="k d">− Deleted</span> <b>${esc(b ? b.name : id)}</b></div>`;
      const lines = GC.diff(b ? GC.clean(b) : null, GC.clean(ch));
      return `<div class="diff"><span class="k ${b ? 'c' : 'a'}">${b ? '✎ Changed' : '+ Added'}</span> <b>${esc(ch.name || 'New course')}</b><ul>${lines.slice(0, 6).map(l => `<li>${esc(l)}</li>`).join('')}${lines.length > 6 ? `<li>and ${lines.length - 6} more</li>` : ''}</ul></div>`; }).join('');
    sheet(`<div class="eyebrow">Publish to GitHub</div><h2>Review ${ids.length} change${ids.length === 1 ? '' : 's'}</h2>${items}
      ${bad.length ? `<p class="warn">Fix ${bad.map(id => esc(adm.changes[id].name || 'the new course')).join(', ')} first: ${esc(GC.check(GC.clean(adm.changes[bad[0]])).find(x => x.k === 'err').m.toLowerCase())}.</p>` : ''}
      <label class="field" style="margin-top:12px"><span>Note for the history (optional)</span><input id="admNote" maxlength="80" value="${esc(admNote)}" placeholder="e.g. Added Wilderness Club"></label>
      <ul class="note admsteps"><li>The old file is saved to <b>golf/backups/</b> first (the newest ${GC.KEEP_BACKUPS} are kept).</li><li>The list gets a new version, so every app picks it up next time it checks, or right away with Reload.</li></ul>
      <p class="note" id="admProg" role="status"></p>
      <div class="row end"><button class="btn danger" data-act="admDiscard" style="margin-right:auto">Discard all</button><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="admPublish" ${bad.length ? 'disabled' : ''}>Publish to GitHub</button></div>
      <p class="note" style="text-align:center">Saves golf/courses.json in apexfoundryworks/site. Live for everyone in about a minute.</p>`);
  }
  function admPublish(btn) {
    admNote = ($('#admNote') || {}).value || '';
    btn.disabled = true;
    const prog = s => { const p = $('#admProg'); if (p) { p.classList.remove('warn'); p.textContent = s; } };
    GC.publish({ token: adm.token, changes: adm.changes, customTees: adm.customTees || [], note: admNote, progress: prog }).then(res => {
      adm.base = { sha: res.sha, version: res.data.version, customTees: res.data.customTees || [], courses: res.data.courses, at: Date.now() };
      adm.changes = {}; adm.customTees = []; admNote = ''; admSel = null; admEd = null; saveAdm();
      useList(res.data); closeSheet(); renderAdmin();
      toast(`Published: ${res.data.courses.length} course${res.data.courses.length === 1 ? '' : 's'}. Live for everyone in about a minute.`);
    }).catch(e => { const p = $('#admProg'); if (p) { p.classList.add('warn'); p.textContent = e.message || String(e); } btn.disabled = false; });
  }
  function admHere() {
    if (!navigator.geolocation) { toast('This browser can\'t share your location.'); return; }
    toast('Finding where you are…');
    navigator.geolocation.getCurrentPosition(p => { if (!admEd) return; admEd.lat = Math.round(p.coords.latitude * 1e5) / 1e5; admEd.lon = Math.round(p.coords.longitude * 1e5) / 1e5; admCommit(); drawAdmEd(); toast(`Location set (within about ${Math.round(p.coords.accuracy * 1.094)} yards).`); },
      e => toast(e.code === 1 ? 'Location is off for this site. ' + locationHow() : 'Couldn\'t find where you are. Try again outside.'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  // A tee name that isn't in the list: kept on this device until the next publish, then in
  // courses.json (customTees), so it's in the tee list on every device after that.
  function customTeeSheet(i) {
    sheet(`<h2>Add a custom tee</h2><p class="sub">For tees that aren't in the list, like Combo or Family. It's saved with the course list when you publish, so it shows in the tee list next time, on all your devices.</p>
      <label class="field"><span>Tee name</span><input id="ctName" maxlength="20" autocomplete="off" placeholder="e.g. Combo"></label>
      <p class="note" id="ctMsg" role="status"></p>
      <div class="row end"><button class="btn" data-act="admBackToEd">Cancel</button><button class="btn pri" data-act="ctAdd" data-ti="${i}">Add tee</button></div>`);
    setTimeout(() => { const f = $('#ctName'); if (f) f.focus(); }, 50);
  }
  function addCustomTee(i) {
    let n = ($('#ctName').value || '').trim().replace(/\s+/g, ' ');
    if (!n) { $('#ctMsg').textContent = 'Type a name first.'; return; }
    n = n[0].toUpperCase() + n.slice(1);
    const known = allTees().find(x => sameName(x, n));
    if (admEd && admEd.tees.some((t, j) => j !== i && sameName(t.name, known || n))) { $('#ctMsg').textContent = 'This course already has those tees.'; return; }
    if (!known) { adm.customTees = (adm.customTees || []).concat(n); }
    if (admEd && admEd.tees[i]) { admEd.tees[i].name = known || n; admTee = i; admCommit(); }
    saveAdm(); closeSheet(); drawAdmEd(); toast(known ? `${known} is already in the list.` : `${n} added to the tee list.`);
  }
  function adminSettings() {
    return `<span class="label">Course list admin</span>${isAdmin()
      ? `<p class="note" style="margin-top:0">This device can edit and publish the shared course list.</p><div class="row"><button class="btn small" data-act="goAdmin">Edit the course list</button><button class="btn small danger" data-act="admForget">Forget token</button></div>`
      : `<details class="quick"><summary>Keep the shared course list</summary><p class="note">Only for whoever looks after the course list everyone picks from. On GitHub, make a fine-grained token with access to <b>apexfoundryworks/site</b> and <b>Contents: Read and write</b>, then paste it here. It stays on this device only.</p>
        <label class="field"><span>GitHub token</span><input id="admTok" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></label><button class="btn small" data-act="admSaveTok">Check and save</button><p class="note" id="admTokMsg" role="status"></p></details>`}`;
  }
  function admSaveTok() {
    const tok = ($('#admTok').value || '').trim(), msg = $('#admTokMsg');
    if (!tok) { msg.textContent = 'Paste the token first.'; return; }
    msg.textContent = 'Checking with GitHub…';
    GC.github(tok).read().then(() => { adm.token = tok; adm.base = null; saveAdm(); closeSheet(); updateAdminTab(); go('admin'); toast('Token saved on this device. You can edit the course list.'); },
      e => { msg.textContent = e.message || String(e); });
  }
  const updateAdminTab = () => $$('.admtab').forEach(b => b.classList.toggle('hidden', !isAdmin()));

  /* ---------- Export / import / sample ---------- */
  function exportAll() {
    const data = { app: 'centerline-golf', version: VERSION, exported: new Date().toISOString(), courses: db.courses, rounds: db.rounds };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `golf-stats-${today()}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    db.lastBackup = Date.now(); save(); toast('Exported. On iPhone or iPad choose Save to Files.');
  }
  function importData(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { toast('That file is not a Golf Stats backup.'); return; }
    if (!d || d.app !== 'centerline-golf' || !Array.isArray(d.rounds)) { toast('That file is not a Golf Stats backup.'); return; }
    let nc = 0, nr = 0;
    const merge = (list, items, ok) => items.forEach(it => { if (!ok(it)) return; const i = list.findIndex(x => x.id === it.id);
      if (i < 0) { list.push(it); return 1; } if ((it.updated || 0) > (list[i].updated || 0)) list[i] = it; });
    (d.courses || []).forEach(c => { if (c && c.id && Array.isArray(c.holes)) { const had = course(c.id); merge(db.courses, [c], () => true); if (!had) nc++; } });
    d.rounds.forEach(r => { if (r && r.id && Array.isArray(r.holes) && r.course) { const had = round(r.id); merge(db.rounds, [r], () => true); if (!had) nr++; } });
    save(); render(); toast(`Imported ${nr} new round${nr === 1 ? '' : 's'} and ${nc} new course${nc === 1 ? '' : 's'}.`);
  }
  function loadSample() {
    if (db.rounds.some(r => r.sample)) { toast('Sample rounds are already loaded.'); return; }
    const c = { id: 'sample-course', name: 'Sample Links', tees: 'White', rating: 70.4, slope: 124, sample: true, updated: Date.now(),
      holes: STD_PARS.map((p, i) => ({ par: p, yards: p === 3 ? 150 + (i * 7) % 40 : p === 4 ? 340 + (i * 13) % 70 : 490 + (i * 11) % 50, hcp: STD_HCP[i] })) };
    if (!course(c.id)) db.courses.push(c);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 8; k++) {
      const d = new Date(); d.setDate(d.getDate() - (8 - k) * 9);
      const skill = 0.55 - k * 0.025;
      const holes = c.holes.map((h, i) => {
        const fwHit = rnd() > skill - 0.1, gir = rnd() > skill + 0.05;
        const putts = gir ? (rnd() < 0.18 ? 1 : rnd() < 0.85 ? 2 : 3) : (rnd() < 0.35 ? 1 : rnd() < 0.9 ? 2 : 3);
        const toGreen = gir ? h.par - 2 - (h.par === 5 && rnd() < 0.15 ? 1 : 0) : h.par - 1 + (rnd() < 0.35 ? 1 : 0);
        const pen = rnd() < 0.06 ? 1 : 0;
        const fw = h.par < 4 ? null : fwHit ? 'hit' : ['left', 'right', 'right', 'short'][Math.floor(rnd() * 4)];
        return { n: i + 1, par: h.par, yards: h.yards, hcp: h.hcp, strokes: toGreen + putts + pen, putts, fw, pen, sand: !gir && rnd() < 0.2, done: true };
      });
      db.rounds.push({ id: 'sample-' + k, courseId: c.id, course: { name: c.name, tees: c.tees, rating: c.rating, slope: c.slope, size: 18 }, date: new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), holes, cur: 17, finished: true, sample: true, updated: Date.now() + k });
    }
    // The latest sample round was played with a group, with skins and Nassau.
    const lastR = db.rounds.find(r => r.id === 'sample-7');
    if (lastR) {
      lastR.players = [{ name: 'Alex' }, { name: 'Sam' }, { name: 'Jordan' }];
      lastR.games = { skins: true, skinAmt: 2, nassau: true, nassauAmt: 5 };
      lastR.holes.forEach(h => { h.ps = [0.5, 0.35, 0.6].map(sk => { const x = rnd(); return h.par + (x < sk * 0.3 ? -1 : x < sk ? 0 : x < sk + 0.35 ? 1 : 2); }); });
    }
    // Clubs and measured distances on every sample hole, so the Clubs card has something to show.
    const IRON = [[200, 'Hybrid'], [185, '5i'], [172, '6i'], [160, '7i'], [148, '8i'], [136, '9i'], [122, 'PW'], [105, 'GW'], [0, 'SW']];
    const ironFor = y => IRON.find(([d]) => y >= d)[1];
    db.rounds.filter(r => r.sample).forEach(r => r.holes.forEach(h => {
      if (h.par === 3) { h.tee = ironFor(h.yards); h.shots = [{ club: h.tee, yds: Math.round(h.yards - 8 + rnd() * 16), t: 0 }]; return; }
      h.tee = h.par === 4 && h.yards < 360 && rnd() < 0.5 ? '3W' : 'Driver';
      const d = Math.round((h.tee === 'Driver' ? 228 : 205) + (rnd() - 0.5) * 50);
      const left = h.par === 5 ? Math.max(90, h.yards - d - 215) : Math.max(60, h.yards - d);
      h.appr = ironFor(left);
      h.shots = [{ club: h.tee, yds: d, t: 0 }];
      if (h.par === 5) h.shots.push({ club: '3W', yds: Math.round(200 + (rnd() - 0.5) * 30), t: 0 });
    }));
    save(); toast('Loaded 8 sample rounds. Remove them any time from the ⋯ menu.'); go('stats');
  }
  /* ---------- Sync between devices ---------- */
  // Courses and rounds stay the same on every device through one secret, encrypted gist in the
  // user's own GitHub account, using the engine in gistsync.js. It merges item by item, so rounds played on
  // different devices all end up everywhere. Sample data, settings, which round is open and a
  // half-measured GPS shot stay on each device.
  let sync = null, syncMsg = '', gsParse = null;
  const syncOn = () => !!(sync && sync.on());
  function syncInit(m) {
    gsParse = m.gsParseSetup;
    sync = m.createGistSync({
      // These names, app 'centerline-golf' in backups and the clsGolf.* storage keys date from the app's
      // first home, centerlinesports.app. Keep them: backups and sync made there must work here.
      key: 'clsGolf.sync', file: 'golf-stats-sync.json', desc: 'Center Line Sports Golf Stats sync (encrypted)', app: 'centerline-golf',
      collections: [
        { kind: 'c', name: 'courses', time: x => +x.updated || 0 },
        { kind: 'r', name: 'rounds', time: x => +x.updated || 0 }],
      local: () => ({ courses: db.courses, rounds: db.rounds }),
      clean: x => { if (x.sample) return null; delete x.gpsFrom; return x; },
      apply: syncApply,
      status: m => { syncMsg = m; if (m) toast(m); renderSyncBox(); },
      done: ({ changedLocal, quiet }) => { if (!quiet) toast(changedLocal ? 'Synced: updated from your other devices.' : 'Synced.'); },
      toast,
      render: renderSyncBox,
    });
    sync.boot();
  }
  function syncApply(d) {
    const marks = new Map(db.rounds.filter(r => r.gpsFrom).map(r => [r.id, r.gpsFrom]));
    db.courses = d.courses.concat(db.courses.filter(c => c.sample));
    db.rounds = d.rounds.map(r => marks.has(r.id) ? { ...r, gpsFrom: marks.get(r.id) } : r).concat(db.rounds.filter(r => r.sample));
    if (db.active && !activeRound()) db.active = null;
    save(); render();
  }
  const syncAgo = t => { if (!t) return 'not yet'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };
  function syncBoxHtml() {
    if (!sync) return `<p class="sub">Sync works when the app is opened from apexfoundryworks.com (not from a file on your computer).</p>`;
    if (!syncOn()) return `<p class="sub">Keep your courses and rounds the same on your iPhone, iPad and Mac. They are stored, encrypted, in a secret gist on your own free GitHub account. Settings and sample rounds stay on each device.</p>
      <div class="syh">Already syncing on another device?</div>
      <p class="note">There, open ⋯ → Sync and tap <b>Copy setup link</b>. Send it to yourself (AirDrop, Notes, Messages), copy it and paste it here. On iPhone and iPad this is the way to set up the Home Screen app, because it doesn't open links.</p>
      <label class="field"><span>Setup link</span><input id="syLink" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…#sync=…"></label>
      <div class="row"><button class="btn pri" data-act="syncUseLink">Use setup link</button></div>
      <div class="syh">First device</div>
      <ol class="note"><li>On GitHub, create a token: Settings → Developer settings → Fine-grained tokens → <b>Generate new token</b>, with <b>Account permissions → Gists: Read and write</b> (nothing else). A classic token with only the <b>gist</b> scope works too.</li><li>Paste it below and tap <b>Turn on sync</b>.</li></ol>
      <label class="field"><span>GitHub token</span><input id="syTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></label>
      <label class="field" id="syKeyRow" hidden><span>Sync key (from your other device)</span><input id="syKey" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <div class="row"><button class="btn pri" data-act="syncOn">Turn on sync</button></div><p class="note" id="syMsg" role="status"></p>`;
    const s = sync.state();
    return `<p class="sub">✅ Sync is on. Last synced <b>${syncAgo(s.last)}</b>.</p>${syncMsg ? `<p class="mwarn" role="alert">${esc(syncMsg)}</p>` : ''}
      <div class="row wrap"><button class="btn pri" data-act="syncNow">Sync now</button><button class="btn" data-act="syncLink">Copy setup link</button></div>
      <input id="syLinkOut" class="linkout" readonly hidden aria-label="Setup link">
      <p class="note">To add a device, tap <b>Copy setup link</b>, send it to yourself, then on the other device open ⋯ → Sync and paste it under <b>Setup link</b>. The link holds your token and sync key, so keep it to yourself. Rounds sync when the app opens, a few seconds after a change, when you leave the app, and every 2 minutes while it's open.</p>
      <details class="quick"><summary>Change token</summary><p class="note">Use this when GitHub turns down the old one (tokens can expire).</p>
        <label class="field"><span>New GitHub token</span><input id="syNewTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <div class="row"><button class="btn" data-act="syncToken">Save token</button></div></details>
      <details class="quick"><summary>Show sync key</summary><p class="note">Only needed if you set up another device with a token instead of the setup link.</p><code class="synckey">${esc(s.k)}</code></details>
      <div class="row"><button class="btn danger" data-act="syncOff">Turn off on this device</button></div>`;
  }
  function renderSyncBox() { const b = $('#syncBox'); if (b) b.innerHTML = syncBoxHtml(); }
  function syncSheet() { sheet(`<h2>Sync between devices</h2><div id="syncBox">${syncBoxHtml()}</div><div class="row end"><button class="btn pri" data-act="close">Done</button></div>`); }
  async function syncStart(fn) {
    const msg = $('#syMsg'); if (msg) msg.textContent = 'Connecting to GitHub…';
    try { await fn(); toast('Sync is on.'); renderSyncBox(); }
    catch (e) {
      if (e.code === 'needkey') { const k = $('#syKeyRow'); if (k) k.hidden = false; }
      if (msg) msg.textContent = e.code === 'needkey' ? 'Sync is already set up on another device. Use its setup link above, or paste its sync key (⋯ → Sync → Show sync key there).'
        : e.code === 'auth' ? 'GitHub turned down that token. Check it has Gists: Read and write.'
        : e.code === 'key' ? 'That sync key does not match the one your other device uses.'
        : e.code === 'link' ? e.message : 'Could not turn on sync: ' + (e.message || e);
    }
  }
  function removeSample() {
    db.rounds = db.rounds.filter(r => !r.sample);
    db.courses = db.courses.filter(c => !c.sample || db.rounds.some(r => r.courseId === c.id));
    save(); render(); toast('Sample rounds removed.');
  }

  /* ---------- Sheets, toasts, tooltips ---------- */
  function sheet(html) {
    closeSheet();
    const s = document.createElement('div'); s.className = 'sheet'; s.id = 'sheet';
    s.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
    s.addEventListener('click', e => { if (e.target === s) closeSheet(); });
    document.body.appendChild(s);
    const first = $('input,select,button', s); if (first && first.tagName !== 'BUTTON' && matchMedia('(pointer:fine)').matches) first.focus();
  }
  function closeSheet() { const s = $('#sheet'); if (s) s.remove(); }
  // ◀ Back (Android's back button or swipe, a browser's Back) closes an open sheet or the ⋯ menu
  // instead of leaving the app. While a sheet is open, one extra history entry (state.clsBack)
  // sits on top; Back pops it and closes the sheet. Closed another way (✕, a tap outside,
  // Escape), the entry comes off again so the next Back leaves as before.
  let backGuard = false, backSkip = 0;
  // Screens open at the top; without this, closing a sheet puts back the scroll of the screen it was opened from.
  try { history.scrollRestoration = 'manual'; } catch (e) {}
  function backSync() {
    const open = !!$('#sheet');
    if (open && !backGuard) { try { history.pushState({ ...(history.state || {}), clsBack: 1 }, ''); backGuard = true; } catch (e) {} }
    else if (!open && backGuard) { backGuard = false; if (history.state && history.state.clsBack) { backSkip++; history.back(); } }
  }
  addEventListener('popstate', () => {
    if (backSkip) { backSkip--; queueMicrotask(backSync); return; }
    if (!backGuard) return;
    backGuard = false;
    // In Start a round on a phone, Back goes from the tees to the courses first.
    if ($('#srList') && sr.step === 'tees' && !srWide()) srStep('course'); else closeSheet();
    queueMicrotask(backSync);
  });
  new MutationObserver(() => queueMicrotask(backSync)).observe(document.body, { childList: true });
  // 💬 Ask a question: the help chat. It answers from
  // how-to.html, on the device (helpchat.js explains how).
  // It loads as a module the first time, so a file:// page can't use it.
  let helpChat = null;
  const getHelpChat = () => helpChat || (helpChat = import('./helpchat.js').then(m => m.createHelpChat({
    guide: 'how-to.html', app: 'Golf Stats',
    starters: ['How do I add my course?', 'How is GIR worked out?', 'How do skins work?', 'How do I share my round?', 'How do I move rounds to my iPad?'],
    synonyms: [['fairway', 'fw', 'fairways'], ['gir', 'green', 'greens', 'regulation'], ['putt', 'putts', 'putting', 'putter'], ['handicap', 'index', 'differential'],
      ['tee', 'tees'], ['club', 'clubs', 'bag', 'driver', 'iron', 'wedge', 'hybrid', 'wood'], ['score', 'strokes', 'stroke'], ['skins', 'nassau', 'bet', 'game', 'games', 'wager', 'money'],
      ['partner', 'partners', 'friend', 'buddy', 'group'], ['scorecard', 'card'], ['gps', 'distance', 'yards', 'yardage'], ['picture', 'image', 'photo'], ['goal', 'goals', 'target']],
  })).catch(e => { helpChat = null; throw e; }));
  function askSheet() {
    sheet(`<div class="askp"><div class="askh"><h2>Ask a question<small>Answers come from the How to use guide</small></h2><button class="btn" data-act="close">Close</button></div><div id="askBody"></div></div>`);
    $('#sheet .panel').classList.add('askpanel');
    getHelpChat().then(c => { const el = $('#askBody'); if (el) c.mount(el); }, () => { closeSheet(); toast('Ask a question needs the app opened from the web. Try ⋯ → How to use.'); });
  }
  let confirmFn = null;
  function confirmSheet(title, text, yes, fn) {
    confirmFn = fn;
    sheet(`<h2>${title}</h2><p class="sub">${text}</p><div class="row end"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="confirmYes">${yes}</button></div>`);
  }
  // New-version popup. The service worker has already saved the new copy, so
  // "Update now" just reloads (everything is saved as you tap); "Not now" leaves
  // it for the next time the app opens. After the reload a toast confirms it.
  const UPD_KEY = KEY + '.justUpdated';
  let updLater = false;
  function showUpdate() {
    if (updLater || $('#updPop')) return;
    const u = document.createElement('div'); u.id = 'updPop'; u.className = 'sheet updpop';
    u.innerHTML = `<div class="panel" role="alertdialog" aria-modal="true" aria-labelledby="updT" aria-describedby="updD">
      <div class="uic" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg></div>
      <h2 id="updT">Update ready</h2>
      <p id="updD" class="sub">A new version of Golf Stats is ready to use. Your rounds and courses are saved and won't change.</p>
      <span class="uver">You have version ${VERSION}</span>
      <div class="ubtns"><button class="btn" data-upd="later">Not now</button><button class="btn pri" data-upd="now">Update now</button></div>
      <p class="note">Not now? It updates by itself the next time you open the app.</p></div>`;
    u.addEventListener('click', e => {
      const b = e.target.closest('[data-upd]'); if (!b) return;
      if (b.dataset.upd === 'now') { try { save(); sessionStorage.setItem(UPD_KEY, '1'); } catch (err) {} location.reload(); }
      else { updLater = true; u.remove(); }
    });
    document.body.appendChild(u);
    setTimeout(() => { const b = $('[data-upd="now"]', u); if (b) b.focus(); }, 50);
  }
  // Show the popup only when the saved golf.js really has a different VERSION, so a
  // file that changed without a new version (or a slow web cache) never shows it.
  async function updateIfNewer() {
    try {
      const t = await (await fetch('golf.js')).text(), m = t.match(/const VERSION = '([^']+)'/);
      if (m && m[1] === VERSION) return;
    } catch (err) {}
    showUpdate();
  }
  function justUpdated() {
    try { if (!sessionStorage.getItem(UPD_KEY)) return; sessionStorage.removeItem(UPD_KEY); } catch (err) { return; }
    setTimeout(() => toast(`✓ Updated to version ${VERSION}`), 400);
  }
  let toastT;
  function toast(msg) {
    let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 3200);
  }
  // ⋯ menu: grouped rows like iPhone Settings (This round, Your app, Backup, sample rounds).
  const MI = {
    share: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M7 14h10v7H7z"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5a3 3 0 0 1 0 6M21 20c0-2.6-1.6-4.8-4-5.6"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7"/><path d="M12 17h.01"/>',
    up: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M5 15v4h14v-4"/>',
    down: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 15v4h14v-4"/>',
    flag: '<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/>',
    list: '<path d="M4 19c4-1 6-6 9-7s5 1 7-1"/><circle cx="18" cy="7" r="2"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.6-4.6L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.6L20 16"/><path d="M20 21v-5h-5"/>',
  };
  const mrow = (act, tone, icon, title, sub) => `<button class="mrow" data-act="${act}"><span class="mi ${tone}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${MI[icon]}</svg></span><span class="mt">${title}${sub ? `<small>${sub}</small>` : ''}</span><span class="chev" aria-hidden="true">›</span></button>`;
  function menu() {
    const r = round(viewRound) || activeRound();
    if (r) viewRound = r.id;
    const real = db.rounds.some(x => !x.sample);
    const stale = real && !syncOn() && (!db.lastBackup || Date.now() - db.lastBackup > 30 * 864e5);
    const syncSub = !syncOn() ? 'iPhone, iPad and Mac' : syncMsg ? '⚠︎ Needs attention' : 'On · last synced ' + syncAgo(sync.state().last);
    sheet(`<div class="mmenu"><h2>Golf Stats</h2><p class="msub">Free, no ads, no account · v${VERSION}</p>
      ${stale ? `<div class="mwarn" role="note">⚠︎ ${db.lastBackup ? 'Last backup was over a month ago.' : 'Not backed up yet.'} Export a copy so you don't lose your rounds.</div>` : ''}
      ${r ? `<div class="mgt">This round</div><div class="mgrp">
        ${mrow('emailRound', 'g', 'mail', 'Email round', 'Scorecard and stats as a PDF')}
        ${mrow('share', 'g', 'share', 'Share image', esc(r.course.name) + ' · ' + fmtDate(r.date))}
        ${mrow('printFromMenu', 'g', 'print', 'Print or save PDF')}
        ${mrow('editPlayers', 'g', 'people', 'Players and games', hasGroup(r) ? 'With ' + others(r).map(p => esc(p.name)).join(', ') : 'Add the people you played with')}</div>` : ''}
      <div class="mgt">Your app</div><div class="mgrp">
        ${mrow('settings', 'b', 'gear', 'Settings', 'Name, clubs, scorecard, picture, goals')}
        ${mrow('sync', 'b', 'sync', 'Sync between devices', syncSub)}
        ${mrow('reloadCourses', 'b', 'list', 'Reload course list', listLabel())}
        ${mrow('ask', 'b', 'chat', 'Ask a question', 'Answers from the guide')}
        ${mrow('howto', 'b', 'help', 'How to use')}
        ${ah && !ah.ahInstalled() ? mrow('addHome', 'b', 'up', 'Add to Home Screen', 'Open it like an app, even offline') : ''}</div>
      ${isAdmin() ? `<div class="mgt">Course list admin</div><div class="mgrp">${mrow('goAdmin', 'a', 'edit', 'Edit the shared course list', (() => { const k = admCounts(); return k.n ? `${k.n} change${k.n === 1 ? '' : 's'} not published` : 'Add courses and publish them'; })())}</div>` : ''}
      <div class="mgt">Backup</div><div class="mgrp">
        ${mrow('export', 'a', 'up', 'Export backup', db.lastBackup ? 'Last backup ' + new Date(db.lastBackup).toLocaleDateString() : 'Never backed up')}
        ${mrow('import', 'a', 'down', 'Import backup', 'Merges with what is here')}</div>
      <div class="mgrp">${db.rounds.some(x => x.sample) ? mrow('unsample', 'm', 'flag', 'Remove sample rounds') : mrow('sample', 'm', 'flag', 'Load sample rounds', 'To try out the stats')}</div>
      <p class="msub" style="text-align:center;margin:10px 0 0">The handicap is an estimate, not an official Handicap Index. Not affiliated with the USGA or any golf course.</p>
      <p class="msub" style="text-align:center;margin:6px 0 0">© 2026 Apex Foundry Works. All rights reserved. · <a href="../terms/" target="_blank" rel="noopener" style="color:inherit">Terms</a> · <a href="../terms/#privacy" target="_blank" rel="noopener" style="color:inherit">Privacy</a></p>
      <div class="mfoot"><span>${syncOn() ? 'Rounds sync between your devices through your own GitHub account.' : 'Rounds are saved on this device only. Export to back up, or turn on Sync.'}</span><button class="btn pri" data-act="close">Done</button></div></div>`);
  }

  // Tooltips for chart marks: hover on a Mac, tap on iPhone and iPad.
  const tip = document.createElement('div'); tip.className = 'tip hidden'; document.body.appendChild(tip);
  function showTip(g, x, y) {
    tip.innerHTML = g.dataset.tip; tip.classList.remove('hidden');
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
    tip.style.top = Math.max(8, y - h - 14) + 'px';
  }
  document.addEventListener('pointermove', e => { const g = e.target.closest && e.target.closest('[data-tip]'); if (g && e.pointerType === 'mouse') showTip(g, e.clientX, e.clientY); else if (e.pointerType === 'mouse') tip.classList.add('hidden'); });
  document.addEventListener('pointerdown', e => { const g = e.target.closest && e.target.closest('[data-tip]'); if (g) showTip(g, e.clientX, e.clientY); else tip.classList.add('hidden'); });
  addEventListener('scroll', () => tip.classList.add('hidden'), { passive: true });

  /* ---------- Events ---------- */
  document.addEventListener('click', e => {
    const goBtn = e.target.closest('[data-go]');
    if (goBtn) { closeSheet(); if (goBtn.dataset.go === 'summary' && activeRound()) viewRound = db.active; go(goBtn.dataset.go); return; }
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const a = b.dataset.act, r = activeRound();
    if (STAT_ACTS[a]) statOnce(STAT_ACTS[a]);
    if (b.tagName === 'A') e.preventDefault();
    switch (a) {
      case 'strokes': setHole(h => { h.strokes = Math.max(1, Math.min(15, h.strokes + +b.dataset.d)); }); break;
      case 'fw': setHole(h => { h.fw = h.fw === b.dataset.v ? null : b.dataset.v; }); break;
      case 'putts': setHole(h => { h.putts = b.dataset.v === '4+' ? (h.putts >= 4 ? (h.putts + 1 > h.strokes - 1 || h.putts >= 9 ? 4 : h.putts + 1) : 4) : +b.dataset.v; }); break;
      case 'pen': setHole(h => { h.pen = Math.max(0, Math.min(h.strokes - 1, (h.pen || 0) + +b.dataset.d)); }); break;
      case 'sand': setHole(h => { h.sand = b.dataset.v === '1'; }); break;
      case 'step2': step = 2; renderPlay(); window.scrollTo(0, 0); break;
      case 'step1': step = 1; renderPlay(); window.scrollTo(0, 0); break;
      case 'prev': if (r) moveTo(r, r.cur - 1); break;
      case 'hole': if (r) moveTo(r, +b.dataset.i); break;
      case 'next': if (!r) break;
        r.holes[r.cur].done = true;
        if (r.cur === r.holes.length - 1) { const left = r.holes.filter(h => !h.done).length;
          if (left) { confirmSheet('Finish the round?', `${left} hole${left === 1 ? ' has' : 's have'} no score yet. They will be left off your stats.`, 'Finish round', () => finishRound(r)); save(); renderPlay(); }
          else finishRound(r); }
        else { const nxt = r.holes.findIndex((h, i) => i > r.cur && !h.done); moveTo(r, nxt > 0 ? nxt : r.cur + 1); }
        break;
      case 'editHole': if (r) { const h = r.holes[r.cur];
        sheet(`<h2>Hole ${h.n}${fromList(r) ? ' · this round' : ''}</h2><span class="label">Par</span><div class="parpick" style="gap:10px">${[3, 4, 5].map(p => `<button data-act="setPar" data-v="${p}" aria-pressed="${h.par === p}" style="width:56px;height:56px;font-size:20px">${p}</button>`).join('')}</div>
          <div class="fields2" style="margin-top:14px"><label class="field"><span>Yards</span><input id="ehY" inputmode="numeric" value="${h.yards ?? ''}"></label><label class="field"><span>Handicap</span><input id="ehH" inputmode="numeric" value="${h.hcp ?? ''}"></label></div>
          <p class="note">${fromList(r) ? (inSheet(fromList(r).src.id) ? '🔒 This course comes from your Google Sheet. Your fix changes <b>this round only</b>. To fix it for good, change the sheet.' : '🔒 This course comes from the shared course list. Your fix changes <b>this round only</b>, so the course keeps getting course list updates.') : holeCourse(r, h).two ? 'Par and yards are saved to this round and to the course. Handicap is for this round only.' : 'Changes are saved to this round and to the course.'}</p><div class="row end"><button class="btn pri" data-act="saveHole">Done</button></div>`); }
        break;
      case 'editInList': if (r) editInList(r); break;
      case 'setPar': $$('[data-act="setPar"]').forEach(x => x.setAttribute('aria-pressed', x === b)); break;
      case 'saveHole': if (r) { const h = r.holes[r.cur], p = $('[data-act="setPar"][aria-pressed="true"]'); const y = parseInt($('#ehY').value, 10), hc = parseInt($('#ehH').value, 10);
        const was = h.par; h.par = p ? +p.dataset.v : h.par; h.yards = y > 0 ? y : null; h.hcp = hc > 0 ? hc : null;
        if (!h.done && h.strokes === was) h.strokes = h.par;
        if (h.par < 4) h.fw = null;
        const { c, i, two } = holeCourse(r, h); if (c && !c.src && c.holes[i]) { Object.assign(c.holes[i], { par: h.par, yards: h.yards }, two ? {} : { hcp: h.hcp }); c.updated = Date.now(); }
        r.updated = Date.now(); save(); closeSheet(); renderPlay(); }
        break;
      case 'newRound': newRound(); break;
      case 'startRound': srStart(); break;
      case 'playAgain': { const x = againRound(); if (x && x.id === b.dataset.r) startRound(courseIdsOf(x)[0], today(), whichOf(x)); else renderPlay(); break; }
      case 'srPick': sr.auto = false; if (!srGroups().some(g => g.all.some(x => x.id === sr.c) && g.all.some(x => x.id === b.dataset.c))) srChoose(b.dataset.c); srStep('tees'); break;
      case 'srBack': sr.auto = false; srStep('course'); break;
      case 'srNines': { const was = srNow().t, x = srCourses().find(y => y.id === b.dataset.c), same = was && x.tees.find(t => t.name === was.name);
        sr.auto = false; sr.c = x.id; srTees(x, same && teeId(x, same)); srTapped(b); break; }
      case 'srTee': sr.auto = false; sr.tee = b.dataset.t; srTapped(b); break;
      case 'srHoles': sr.auto = false; sr.which = b.dataset.v; srTapped(b); break;
      case 'newCourseFromRound': courseEditor(null, c => newRound(c.id)); break;
      case 'findFromRound': findQ = sr ? sr.q : ''; findSheet(id => newRound(id)); break;
      case 'findCourse': findSheet(); break;
      case 'ccPick': listed().forEach(c => { if (c.id === b.dataset.c) delete c.failed; }); if (cc.id !== b.dataset.c) { cc.tee = null; cc.hole = 0; } cc.id = b.dataset.c; cc.open = true; drawCc(); ccTop(); break;
      case 'ccNines': cc.id = b.dataset.c; drawCc(); break;
      case 'ccBack': cc.open = false; drawCc(); ccTop(); break;
      case 'layHole': cc.hole = +b.dataset.n; drawCc(); { const x = $(`#ccMain [data-act=layHole][data-n="${b.dataset.n}"]`) || $('#ccMain [data-act=layHole]'); if (x) x.focus({ preventScroll: true }); } if (innerWidth < 900) layTop(); break;
      case 'playMap': playMapSheet(); break;
      case 'ccTee': cc.tee = b.dataset.all ? null : b.dataset.t; drawCc(); break;
      case 'ccMode': { const was = cc.mode; cc.mode = b.dataset.v; if (was === 'print') { renderSummary(); ccTop(); } else drawCc(); break; }
      case 'ccPrint': { const c = ccCourse(cardCourses()); if (!c) break; cc.id = c.id; cc.open = true; cc.mode = 'print';
        cc.pTees = c.tees.some(t => t.name === cc.tee) ? [cc.tee] : c.tees.slice(0, 2).map(t => t.name); renderSummary(); window.scrollTo(0, 0); break; }
      case 'ccPTee': { const t = b.dataset.t, y = scrollY; cc.pTees = cc.pTees.includes(t) ? cc.pTees.filter(x => x !== t) : cc.pTees.concat(t); renderSummary(); window.scrollTo(0, y); break; }
      case 'ccLines': { const y = scrollY; cc.lines = +b.dataset.v; renderSummary(); window.scrollTo(0, y); break; }
      case 'ccPrintNow': window.print(); break;
      case 'cardRetry': { const c = listed().find(x => x.id === b.dataset.c); if (c) { wantCards([c], true); drawCc(); } break; }
      case 'ccStart': { const c = ccCourse(cardCourses()), t = c && (c.tees.find(x => x.name === cc.tee) || c.tees[0]); if (!t) break;
        let id = c.local;
        if (!id) { const lc = GC.toLocal(c, t.name); id = lc.id; if (!course(id)) { db.courses.push({ ...lc, updated: Date.now() }); save(); } }
        newRound(id); break; }
case 'listNear': { const p = pick[b.dataset.w]; p.near = b.dataset.v === '1'; p.st.near = 'All'; p.all = false; if (b.dataset.w === 'cc') { cc.sort = null; cc.st = null; } if (p.near) locate(); drawLists(); break; }
      case 'listState': { const w = b.dataset.w, p = pick[w], v = b.dataset.v, q = (w === 'sr' ? sr.q : findQ).trim();
        if (w === 'cc') { ccState(v); drawCc(); $('#ccList').scrollTop = 0; const x = $('#ccState'); if (x) x.focus({ preventScroll: true }); break; }
        if (q) p.st.q = v; else if (p.near && findPos && !findErr) p.st.near = v; else { settings.courseState = v; saveSettings(); }
        drawLists(); break; }
      case 'ccArea': cc.area = cc.area === b.dataset.v && ccView() === 'areas' ? null : b.dataset.v; drawLists(); break;
      case 'ccSort': { const k = b.dataset.v, s = cc.sort, up = /name|town|area/.test(k) ? 1 : -1; cc.sort = s && s.k === k ? { k, d: -s.d } : { k, d: !s && k === 'name' && !pick.cc.near ? -1 : up }; drawLists(); break; }
      case 'listMore': pick.fc.all = true; drawFind(); break;
      case 'fav': { const k = b.dataset.k, f = favs(), at = b.closest('#ccMain'), row = clubs(cardCourses()).find(x => x.key === k), had = row ? isFav(row, f) : f.includes(k), off = row ? favKeys(row) : [k];
        settings.favs = had ? f.filter(x => !off.includes(x)) : [...f, k]; saveSettings(); if (at) { drawCc(); const x = $('#ccMain .clstar'); if (x) x.focus({ preventScroll: true }); } else { drawLists(); if ($('#ccMain .clstar')) $('#ccMain').innerHTML = ccMain(ccCourse(cardCourses())); }
        if (!had) { const g = clubs(listed()).find(x => x.key === k); if (g) wantCards(g.all, true); } break; }
      case 'oglSearch': oglRun(); break;
      case 'oglPick': oglPick(b.dataset.c); break;
      case 'oglTee': oglReview(b.dataset.c, +b.dataset.i); break;
      case 'findPick': { const sc = listed().find(c => c.id === b.dataset.c); if (!sc) break;
        if (sc.tees.length <= 1 && !clubs(listed()).some(g => g.nines && g.all.includes(sc))) addFromList(sc.id, sc.tees[0] && sc.tees[0].name); else { findOpen = findOpen === sc.id ? null : sc.id; drawFind(); } break; }
      case 'findNines': findOpen = b.dataset.c; drawLists(); break;
      case 'findTee': addFromList(b.dataset.c, b.dataset.t); break;
      case 'newCourseFromFind': { const then = findThen; findThen = null; courseEditor(null, c => { if (then) then(c.id); else renderCourses(); }); break; }
      case 'reloadCourses': if (b.closest('.mmenu')) closeSheet(); reloadList(); break;
      case 'radius': settings.radius = +b.dataset.v; saveSettings(); $$('[data-act="radius"]').forEach(x => { x.setAttribute('aria-checked', x === b); x.setAttribute('aria-pressed', x === b); }); break;
      case 'mySheet': sheetSheet(); break;
      case 'sheetHeads': copyText((b.dataset.v === 'cards' ? GC.SHEET_HEADS : ['Course', 'City', 'State', 'Latitude', 'Longitude']).join('\t'), 'Headings copied. Click cell A1 in the sheet and paste.'); break;
      case 'sheetScript': if (sheetScript) copyText(sheetScript, 'Script copied.'); else toast('The script hasn\'t loaded. Check your connection, then open this again.'); break;
      case 'sheetConnect': { const t = $('#msLink').value, id = GC.sheetId(t); if (id) { sheetRead(b, id); break; }
        const p = $('#msMsg'); p.classList.add('warn'); p.textContent = /docs\.google\.com/.test(t) ? 'That\'s the link to the sheet itself. Use the Web app link from step 2, which starts with script.google.com.' : /\/macros\/library\//.test(t) ? 'That\'s the Library link. Google shows two: copy the one under Web app, which ends in /exec. To see it again in Apps Script, choose Deploy, then Manage deployments.' : 'That isn\'t a Web app link. It starts with https://script.google.com/macros/s/ and ends with /exec.'; break; }
      case 'sheetRead': sheetRead(b); break;
      case 'sheetAsk': { const n = $('#msNames').value.trim(); if (!n) { toast('Type a course name first.'); $('#msNames').focus(); break; } copyText(GC.sheetRequest(n), 'Request copied. Paste it into Claude.'); break; }
      case 'sheetOff': confirmSheet('Disconnect your Google Sheet?', 'The sheet isn\'t changed. Courses you already added here stay, but stop following it.', 'Disconnect', () => { mySheet = null; saveMySheet(); if (view === 'courses') renderCourses(); toast('Sheet disconnected on this device.'); }); break;
      case 'goAdmin': closeSheet(); go('admin'); break;
      case 'admSaveTok': admSaveTok(); break;
      case 'admForget': confirmSheet('Forget the GitHub token on this device?', Object.keys(adm.changes).length ? 'Your unpublished course list changes on this device are dropped too.' : 'You can paste it again any time.', 'Forget token', () => { adm = { token: '', changes: {}, base: null }; admSel = null; admEd = null; saveAdm(); updateAdminTab(); if (view === 'admin') go('play'); toast('Token removed from this device.'); }); break;
      case 'admReload': adm.base = null; admRefresh(); drawAdmTop(); break;
      case 'admF': admF = b.dataset.v; drawAdmList(); break;
      case 'admNew': { admLeave(); const id = 'new-' + uid(); const c = GC.blankCourse(id); adm.changes[id] = GC.clean(c); saveAdm(); admOpen(id); drawAdmTop(); drawAdmList(); drawAdmEd(); window.scrollTo(0, 0); const f = $('[data-af="name"]'); if (f && matchMedia('(pointer:fine)').matches) f.focus(); break; }
      case 'admOpen': admLeave(); admOpen(b.dataset.c); drawAdmList(); drawAdmEd(); drawAdmTop(); window.scrollTo(0, 0); break;
      case 'admBack': case 'admDone': admLeave(); renderAdmin(); window.scrollTo(0, 0); break;
      case 'ctAdd': addCustomTee(+b.dataset.ti); break;
      case 'admBackToEd': closeSheet(); drawAdmEd(); break;
      case 'admTee': admTee = +b.dataset.ti; drawAdmEd(); break;
      case 'admAddTee': { const used = admEd.tees.map(t => t.name); const name = TEES.find(t => !used.some(u => sameName(u, t))) || ''; admEd.tees.push({ name, rating: null, slope: null, yards: Array(admEd.holes).fill(null) }); admTee = admEd.tees.length - 1; admCommit(); drawAdmEd(); break; }
      case 'admDelTee': if (admEd.tees.length <= 1) { toast('Keep at least one set of tees.'); break; } admEd.tees.splice(+b.dataset.ti, 1); admTee = 0; admCommit(); drawAdmEd(); break;
      case 'admPaste': { const pc = GC.parseCard($('#admPaste').value);
        if (!pc.par.length && !pc.hcp.length && !pc.tees.length) { $('#admFound').textContent = 'No Par, Handicap or tee rows found. Start each row with its label, e.g. "Par 4 4 3 …" or "Blue 402 365 …".'; break; }
        GC.fillFromCard(admEd, pc); admTee = 0; admCommit(); drawAdmEd();
        $('#admFound').innerHTML = '<b>Filled:</b> ' + esc([pc.par.length && `par for ${pc.par.length} holes`, pc.hcp.length && `handicap for ${pc.hcp.length}`, pc.tees.length && `yards for ${pc.tees.map(t => t.name + (t.rating ? ' (' + t.rating + (t.slope ? '/' + t.slope : '') + ')' : '')).join(', ')}`].filter(Boolean).join(', ')) + '. Check them below.';
        $('#admFound').classList.add('found'); break; }
      case 'admHere': admHere(); break;
      case 'admDel': { const c = admEd, isNew = !admBase().some(x => x.id === c.id);
        confirmSheet(`Delete ${esc(c.name || 'this course')}?`, isNew ? 'It hasn\'t been published, so it just goes away.' : 'It comes off the list for everyone when you publish. Players who already added it keep their copy.', 'Delete', () => {
          if (isNew) delete adm.changes[c.id]; else adm.changes[c.id] = null; admSel = null; admEd = null; saveAdm(); renderAdmin(); }); break; }
      case 'admRevert': delete adm.changes[admEd.id]; saveAdm(); admOpen(admEd.id); drawAdmTop(); drawAdmList(); drawAdmEd(); toast('Back to the published version.'); break;
      case 'admUndel': delete adm.changes[b.dataset.c]; saveAdm(); drawAdmTop(); drawAdmList(); break;
      case 'admDiscard': confirmSheet('Discard all unpublished changes?', 'The course list goes back to what is on GitHub.', 'Discard', () => { adm.changes = {}; admSel = null; admEd = null; saveAdm(); renderAdmin(); }); break;
      case 'admReview': admReview(); break;
      case 'admPublish': admPublish(b); break;
      case 'finish': { const rr = round(viewRound); if (rr) { const left = rr.holes.filter(h => !h.done).length;
        if (left) confirmSheet('Finish the round?', `${left} hole${left === 1 ? ' has' : 's have'} no score yet. They will be left off your stats.`, 'Finish round', () => finishRound(rr)); else finishRound(rr); } break; }
      case 'reopen': { const rr = round(viewRound); if (rr) { if (activeRound() && db.active !== rr.id) { toast('Finish your round in progress first.'); break; } rr.finished = false; db.active = rr.id; step = 1; save(); go('play'); } break; }
      case 'openHole': { const rr = round(b.dataset.r); if (!rr) break;
        if (rr.finished || db.active !== rr.id) { if (activeRound() && db.active !== rr.id) { toast('Finish your round in progress first.'); break; } rr.finished = false; db.active = rr.id; }
        rr.cur = +b.dataset.i; step = 1; save(); go('play'); break; }
      case 'viewRound': viewRound = b.dataset.r; go('summary'); break;
      case 'delRound': { const rr = round(viewRound); if (rr) confirmSheet('Delete this round?', `${esc(rr.course.name)}, ${fmtDate(rr.date)}. This can't be undone (unless it's in a backup you exported).`, 'Delete round', () => {
        db.rounds = db.rounds.filter(x => x.id !== rr.id); if (db.active === rr.id) db.active = null; viewRound = null; save(); closeSheet(); go('rounds'); }); break; }
      case 'print': case 'printFromMenu': closeSheet(); if (view !== 'summary' || cc.mode === 'print') go('summary'); setTimeout(() => window.print(), 50); break;
      case 'statN': statN = +b.dataset.v; renderStats(); break;
      case 'newCourse': courseEditor(null); break;
      case 'editCourse': courseEditor(course(b.dataset.c)); break;
      case 'layout': { readCourseForm(); const ps = LAYOUTS[b.dataset.v];
        draft.holes = ps.map((p, i) => ({ par: p, yards: (draft.holes[i] || {}).yards || null, hcp: (draft.holes[i] || {}).hcp || STD_HCP[i] }));
        drawCourseForm(); toast(`Pars set for ${ps.length} holes (par ${ps.reduce((a, b2) => a + b2, 0)}).`); break; }
      case 'pasteFill': { const t = $('#pasteCard').value; readCourseForm(); const pc = parseScorecard(t);
        if (!pc.par.length && !pc.yards.length && !pc.hcp.length) { toast('No par, yards or handicap rows found. Label each row, e.g. "Par 4 4 3 …".'); break; }
        const n = pc.par.length >= 18 || pc.yards.length >= 18 || pc.hcp.length >= 18 ? 18 : pc.par.length > 9 || pc.yards.length > 9 ? 18 : 9;
        draft.holes = Array.from({ length: n }, (_, i) => { const o = draft.holes[i] || { par: STD_PARS[i], yards: null, hcp: null };
          return { par: pc.par[i] || o.par || STD_PARS[i], yards: pc.yards[i] || o.yards || null, hcp: pc.hcp[i] || o.hcp || null }; });
        if (pc.rating) draft.rating = pc.rating; if (pc.slope) draft.slope = pc.slope;
        drawCourseForm();
        toast([pc.par.length && `par for ${pc.par.length}`, pc.yards.length && `yards for ${pc.yards.length}`, pc.hcp.length && `handicap for ${pc.hcp.length}`, pc.rating && 'rating', pc.slope && 'slope'].filter(Boolean).join(', ').replace(/^/, 'Filled ') + '. Check them below.');
        break; }
      case 'cpar': readCourseForm(); draft.holes[+b.dataset.i].par = +b.dataset.v; drawCourseForm(); break;
      case 'saveCourse': { readCourseForm();
        if (!draft.name) { toast('Give the course a name.'); $('[data-k="name"]').focus(); break; }
        draft.updated = Date.now(); delete draft.src;   // edited by hand: it stops following the course list
        if (draft.id) { const i = db.courses.findIndex(c => c.id === draft.id); db.courses[i] = draft; } else { draft.id = uid(); db.courses.push(draft); }
        save(); closeSheet(); const then = afterCourse; afterCourse = null; if (then) then(draft); else renderCourses(); toast('Course saved.'); break; }
      case 'delCourse': { const id = draft.id, n = db.rounds.filter(r2 => playedOn(r2, id)).length;
        confirmSheet('Delete this course?', n ? `Your ${n} round${n === 1 ? '' : 's'} on it stay saved, with their scorecards.` : 'This removes it from your list.', 'Delete course', () => { db.courses = db.courses.filter(c => c.id !== id); save(); closeSheet(); renderCourses(); }); break; }
      case 'confirmYes': { const f = confirmFn; confirmFn = null; closeSheet(); if (f) f(); break; }
      case 'close': closeSheet(); break;
      case 'export': closeSheet(); exportAll(); break;
      case 'import': closeSheet(); $('#importFile').click(); break;
      case 'sample': closeSheet(); loadSample(); break;
      case 'sync': syncSheet(); break;
      case 'syncOn': syncStart(() => sync.setup($('#syTok').value, $('#syKey').value)); break;
      case 'syncUseLink': syncStart(() => { const v = gsParse($('#syLink').value); if (!v) { const e = new Error('That is not a setup link. Copy it again on your other device (⋯ → Sync → Copy setup link).'); e.code = 'link'; throw e; } return sync.setup(v.t, v.k); }); break;
      case 'syncNow': sync.now(false); break;
      case 'syncLink': { const link = sync.link(), out = $('#syLinkOut');
        if (out) { out.value = link; out.hidden = false; out.select(); }
        (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Setup link copied. Send it only to yourself.'), () => toast('Copy the link shown below.'));
        break; }
      case 'syncToken': sync.setToken($('#syNewTok').value).then(ok => { if (ok) { toast('Token saved. Sync is running again.'); renderSyncBox(); } }); break;
      case 'syncOff': confirmSheet('Turn off sync on this device?', 'Your rounds stay on this device and in the gist. Other devices keep syncing.', 'Turn off', () => { sync.off(); toast('Sync is off on this device.'); }); break;
      case 'unsample': closeSheet(); removeSample(); break;
      case 'settings': settingsSheet(); break;
      case 'goalT': { const g = GOALS.find(x => x.k === b.dataset.k), c = goalCfg(g); c.t = Math.max(0, c.t + +b.dataset.d); if (/fw|gir|updn/.test(g.k)) c.t = Math.min(100, c.t);
        settings.goals[g.k] = c; saveSettings(); const row = b.closest('.goalrow'); row.querySelector('output').textContent = c.t; row.querySelector('label span').textContent = g.label(c.t); break; }
      case 'pstroke': setHole(h => { const k = +b.dataset.p; h.ps = h.ps || []; h.ps[k] = Math.max(1, Math.min(15, (h.ps[k] || h.par) + +b.dataset.d)); }); break;
      case 'editPlayers': { const rr = round(viewRound); if (rr) playersSheet(rr); break; }
      case 'savePlayers': { const rr = round(b.dataset.r); if (rr) { readPlayersForm(rr); rr.updated = Date.now(); save(); closeSheet(); render(); } break; }
      case 'teeClub': setHole(h => { h.tee = h.tee === b.dataset.v ? null : b.dataset.v; if (h.shots && h.shots[0] && !h.shots[0].club) h.shots[0].club = h.tee; }); break;
      case 'apprClub': setHole(h => { h.appr = h.appr === b.dataset.v ? null : b.dataset.v; if (h.shots && h.shots[1] && !h.shots[1].club) h.shots[1].club = h.appr; }); break;
      case 'bagClub': { const cur = bag(); const v = b.dataset.v; if (cur.includes(v) && cur.length === 1) { toast('Keep at least one club in your bag.'); break; } settings.bag = cur.includes(v) ? cur.filter(c => c !== v) : [...cur, v]; saveSettings(); bagChanged(); break; }
      case 'bag': bagFrom = $('#sheet') && $('[data-act="closeSettings"]', $('#sheet')) ? 'settings' : null; bagSheet(); break;
      case 'bagReset': settings.bag = DEFAULT_BAG.slice(); saveSettings(); bagChanged(); break;
      case 'closeBag': if (bagFrom === 'settings') settingsSheet(); else closeSheet(); break;
      case 'markBall': markBall(); break;
      case 'cancelMark': if (r) { r.gpsFrom = null; save(); renderPlay(); } break;
      case 'delShot': setHole(h => { h.shots.splice(+b.dataset.i, 1); }); break;
      case 'setCard': settings.card = b.dataset.v; saveSettings(); $$('[data-act="setCard"]').forEach(x => x.setAttribute('aria-checked', x.dataset.v === settings.card)); if (view === 'summary') renderSummary(); break;
      case 'sgBase': settings.sgBase = b.dataset.v; saveSettings(); render(); break;
      case 'closeSettings': closeSheet(); render(); break;
      case 'share': { const rr = round(viewRound); if (rr) shareSheet(rr); break; }
      case 'emailRound': { const rr = round(viewRound); if (rr) emailSheet(rr); break; }
      case 'emSend': emSend(); break;
      case 'emSave': emSave(); break;
      case 'doShare': if (shareFile && navigator.canShare && navigator.canShare({ files: [shareFile] })) navigator.share({ files: [shareFile], title: 'My round' }).catch(() => {}); else toast('Sharing isn\'t available here. Use Save image.'); break;
      case 'saveShare': { const a = document.createElement('a'); a.href = $('#sheet').dataset.url; a.download = $('#sheet').dataset.name; document.body.appendChild(a); a.click(); a.remove(); break; }
      case 'setArt': settings.art = +b.dataset.v; saveSettings(); $$('[data-act="setArt"]').forEach(x => x.setAttribute('aria-checked', x === b)); if (view === 'play') renderPlay(); break;
      case 'howto': closeSheet(); window.open('how-to.html', '_blank', 'noopener'); break;
      case 'ask': askSheet(); break;
      case 'addHome': addHome(); break;
      case 'addHomeLater': try { localStorage.setItem(KEY + '.addHomeLater', String(Date.now())); } catch (e) {} render(); break;
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.setting === 'name') { settings.name = t.value.trim(); saveSettings(); }
    if (t.dataset && t.dataset.setting === 'stats') { settings.stats = t.checked; saveSettings(); }
    if (t.dataset && t.dataset.af === 'holes' && t.closest('#admEd')) admInput(t);
    if (t.dataset && t.dataset.act === 'statCourse') { statCourse = t.value; renderStats(); }
    if (t.dataset && t.dataset.goal) { const g = GOALS.find(x => x.k === t.dataset.goal), c = goalCfg(g); c.on = t.checked; settings.goals[g.k] = c; saveSettings(); }
    if (t.dataset && t.dataset.k === 'size') {
      readCourseForm();
      const n = +t.value;
      draft.holes = n === 9 ? draft.holes.slice(0, 9) : draft.holes.concat(STD_PARS.slice(draft.holes.length).map((p, i) => ({ par: p, yards: null, hcp: STD_HCP[draft.holes.length + i] })));
      drawCourseForm();
    }
  });
  document.addEventListener('input', e => { const t = e.target; if (t.closest && t.closest('#admEd') && t.dataset && (t.dataset.tf || t.dataset.hf || (t.dataset.af && t.dataset.af !== 'holes'))) admInput(t); });
  $('#menuBtn').addEventListener('click', menu);
  $('#importFile').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; f.text().then(importData); e.target.value = ''; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeSheet(); return; }
    if (e.key === '?' && !$('#sheet') && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); askSheet(); return; }
    if (view !== 'play' || $('#sheet') || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const r = activeRound(); if (!r) return;
    if (e.key === 'ArrowRight') moveTo(r, r.cur + 1);
    else if (e.key === 'ArrowLeft') moveTo(r, r.cur - 1);
    else if (e.key === '+' || e.key === '=') setHole(h => { h.strokes = Math.min(15, h.strokes + 1); });
    else if (e.key === '-') setHole(h => { h.strokes = Math.max(1, h.strokes - 1); });
    else if (/^[0-4]$/.test(e.key)) setHole(h => { h.putts = +e.key; });
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) gpsStop(); else if (view === 'play' && activeRound()) gpsStart(); });
  // Another tab changed the data: reload it.
  addEventListener('storage', e => { if (e.key === KEY) { db = load(); render(); } });

  // Offline: a service worker keeps the app on the device after the first visit.
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'update-ready') updateIfNewer(); });
    // Say hello so a worker that found an update before this page listened can still tell it.
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { const c = navigator.serviceWorker.controller; if (c) c.postMessage('hello'); }).catch(() => {});
  }

  // Test and console hooks.
  window.golf = { get db() { return db; }, get sync() { return sync; }, settings, strokesGained, goalResults, yardsBetween, clubStats, parseScorecard, get shared() { return shared; }, get mySheet() { return mySheet; }, get site() { return site; }, get admin() { return adm; }, loadList, reloadList, skins, nassau, settle, gameStrokes, allot, shareCanvas, stats, differential, handicapIndex, girOf, reset() { db = blank(); save(); render(); }, askTop: q => getHelpChat().then(c => c.top(q)) };

  // The sync engine is an ES module shared with the other apps; load it once the app is up.
  // (Browsers won't load modules from a file:// page, so there sync just stays unavailable.)
  if (/^https?:$/.test(location.protocol)) window.golfSyncReady = import('./gistsync.js').then(syncInit, e => console.warn('sync unavailable', e));

  $('#appVer').textContent = 'v' + VERSION;
  updateAdminTab();
  // The shared course list: check for a new one a few times a day (⋯ → Reload course list any time).
  if (Date.now() - shared.fetched > 6 * 36e5) loadList().catch(() => {});
  // A first visit has no copy to fall back on, so it gets a second try.
  if (siteStale(6 * 36e5)) loadSite().catch(() => { if (!site.courses.length) setTimeout(() => loadSite().catch(() => {}), 20000); });
  if (mySheet && Date.now() - mySheet.fetched > 6 * 36e5) loadSheet().catch(() => {});
  // Cards still missing for picked and starred courses, now and when a signal comes back.
  followLists();
  window.addEventListener('online', () => followLists(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && db.rounds.some(r => r.bare)) followLists(true); });
  go(activeRound() ? 'play' : 'play');
  justUpdated();
})();
