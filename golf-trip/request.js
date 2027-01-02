// The form that writes the request to paste into Claude. The steps and columns come from the starter file, so the two never disagree.
import { readExcel } from './lists.js';
const YN = ['No', 'Yes'];
// [id, the starter file's question, its usual answer, what to show in an empty box, choices or a kind of box]
export const MAIN = [['city', 'City or cities', '', 'Scottsdale and Phoenix'], ['state', 'State', '', 'Arizona'], ['first', 'First day of golf', '', '', 'date'], ['last', 'Last day of golf', '', '', 'date'], ['golfers', 'Number of golfers', '', '4', 'number'], ['most', 'Most you’d pay per round', '', '$200, or leave blank']];
export const EXTRA = [['stay', 'Where you’re staying', '', 'Hotel name or address'], ['far', 'How far from there is OK?', 'Up to 30 minutes by car', ''], ['private', 'Include private courses?', 'No', '', YN], ['short', 'Include short and 9-hole courses?', 'Yes', '', YN], ['rank', 'What matters most in the ranking?', 'A mix of golfer ratings, design and price', ''], ['cards', 'How many scorecards?', '10 best-ranked', '', ['10 best-ranked', 'All courses', 'None']], ['want', 'Courses you already want', '', 'Papago'], ['more', 'Anything else', '', 'We want to walk one round']];
const MUST = ['city', 'state', 'first', 'last'], MOST = 14, date = s => new Date(s + 'T12:00');
const count = a => Math.round((date(a.last) - date(a.first)) / 864e5) + 1;
export function wrong(a) {
  if (MUST.some(k => !a[k]?.trim())) return 'Fill in the city, state, first day and last day.';
  const n = count(a); return !(n >= 1) ? 'The last day is before the first day.' : n > MOST ? `Choose ${MOST} days or fewer.` : '';
}
let starter;
export const load = () => starter ||= fetch('golf-trip-starter.xlsx').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r)).then(readExcel).catch(e => { starter = null; throw e; });

// What the steps say about the starter file's own tabs, put another way
const SAY = [['that fits the “Fill this in” tab', 'that fits my answers'], ['the tabs and headings of this file', 'the tabs and headings listed below'], [' If city, state or dates are missing, ask for them first.', ''], [/the first tab says where they’re staying/g, 'my answers say where we’re staying'], ['what the first tab says matters most', 'what my answers say matters most'],
  ['exactly as they are here', 'exactly as they are listed below'], [' “Column guide” explains each column.', ' Put each tab’s title in row 1 and its note in row 2, and leave row 3 blank unless a step uses it.'], [/^In “Prices by day”, replace the placeholder.*$/, 'In “Prices by day”, the three headings for each trip day are already worked out below.'], ['Remove “Fill this in”, “Instructions for Claude” and “Column guide”. Add', 'Add']];
export function request(a, tabs) {
  const t = c => String(c?.v ?? '').trim(), short = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), x = date(a.first), y = date(a.last);
  const long = d => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), days = Array.from({ length: count(a) }, (_, i) => { const d = date(a.first); d.setDate(d.getDate() + i); return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + d.getDate(); });
  const when = `${short(x)}–${x.getMonth() === y.getMonth() && x.getFullYear() === y.getFullYear() ? y.getDate() : short(y)}, ${y.getFullYear()}`, clean = s => String(s).replace(/\s+/g, ' ').trim();
  const answers = [...MAIN, ...EXTRA].map(([id, q, usual]) => [q, id === 'first' ? long(x) : id === 'last' ? long(y) : clean(a[id] ?? usual)]).filter(r => r[1]).map(r => `- ${r[0]}${/\?$/.test(r[0]) ? '' : ':'} ${r[1]}`);
  const steps = tabs['Instructions for Claude'].slice(3).filter(r => t(r[0])).map(([n, s]) => t(s) ? `${t(n)}. ${SAY.reduce((z, [from, to]) => z.replace(from, to), t(s))}` : `\n${t(n)}`);
  const guide = tabs['Column guide'].slice(4), set = ['morning', 'noon–2', 'after 2'];
  const layout = Object.entries(tabs).filter(([n]) => !['Fill this in', 'Instructions for Claude', 'Column guide'].includes(n)).map(([name, rows]) => {
    const heads = rows[3].map(t).filter(Boolean).flatMap(h => h === 'Day 1 morning' ? days.flatMap(d => set.map(s => `${d} ${s}`)) : /^Day \d /.test(h) ? [] : [h]);
    const about = guide.filter(r => t(r[0]) === name && !/^Day \d /.test(t(r[1]))).map(r => `- ${t(r[1])}: ${t(r[2])}${t(r[3]) ? ` (such as ${t(r[3])})` : ''}`); if (name === 'Prices by day') about.push(`- ${days[0]} morning, and the rest of the trip days: the lowest price for each golfer. Blank when nothing is listed`);
    return `Tab: ${name}\nNote for row 2: ${t(rows[1]?.[0]).replace(/Prices are for <[^.]*\./, `Prices are for ${when}.`)}\nHeadings, in this order: ${heads.join(' | ')}\n${about.join('\n')}`;
  });
  return `Build a golf trip workbook for me. Research the courses on the web, and give me one finished Excel file (.xlsx) that I can download. There’s no file attached, so make the workbook from scratch. I’ll load it into the Golf Trip Planner (apexfoundryworks.com/golf-trip/), so the tabs and headings have to match what’s below.

MY ANSWERS
${answers.join('\n')}

STEPS
${steps.join('\n').trim()}

TABS AND HEADINGS
Put these tabs in this order, with a title in row 1, the note in row 2, the headings in row 4 and courses from row 5 down. The examples are from other trips.

${layout.join('\n\n')}
`;
}
