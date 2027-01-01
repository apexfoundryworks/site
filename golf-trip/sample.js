// The courses a visitor sees first. All of them, and the towns, are made up. The trip is always 7 to 8 weeks away.
const COURSES = [
  ['Copper Ridge – Canyon', 'Juniper Falls', 4.8, 1240, 'Resort', 120, [245, 189, 110], 18, 72, 7180, 142, 'No', 'Yes', 'The showpiece, with holes along the canyon rim.', 39.541, -98.262, 9, 4.6],
  ['Windmill Dunes', 'Sandy Fork', 4.7, 640, 'Semi-private', 14, [165, null, 88], 18, 71, 6840, 133, 'Yes', 'Yes', 'Links style, and breezy in the afternoon.', 39.338, -98.011, 27, 18.9],
  ['Heron Lake Golf Club', 'Heron Lake', 4.6, 1510, 'Public', 30, [142, 118, 74], 18, 72, 6950, 131, 'Yes', 'Yes', 'Water on ten holes and very good greens.', 39.612, -98.437, 24, 16.2],
  ['Copper Ridge – Meadow', 'Juniper Falls', 4.5, 860, 'Resort', 120, [178, 139, 92], 18, 72, 6790, 128, 'No', 'Yes', 'The gentler course at Copper Ridge.', 39.541, -98.262, 9, 4.6],
  ['Larkspur Hills (27 holes)', 'Heron Lake', 4.4, 720, 'Public', 21, [98, 84, 55], 27, 72, 6610, 126, 'Yes', 'Yes', 'Three nines, so it is easy to fit in extra holes.', 39.583, -98.471, 26, 17.8],
  ['Old Quarry Golf Course', 'Sandy Fork', 4.3, 930, 'Public', 90, [112, 96, 61], 18, 71, 6720, 130, 'No', 'Yes', 'Two memorable holes play across the quarry.', 39.318, -98.052, 26, 18.1],
  ['Blue Mesa Links', 'Sandy Fork', 4.2, 540, 'Public', 14, [89, 72, 48], 18, 70, 6380, 121, 'Yes', 'No', 'Good value on a tighter budget.', 39.362, -98.085, 22, 14.3],
  ['Pine Shadow Country Club', 'Juniper Falls', 4.1, 310, 'Semi-private', 60, [126, 104, 79], 18, 72, 6660, 127, 'No', 'Yes', 'Quiet and shaded.', 39.498, -98.153, 6, 2.9],
  ['Founders Club', 'Juniper Falls', 4.9, 95, 'Private', 30, [310, 310, 310], 18, 72, 7240, 145, 'Yes', 'Yes', 'Private. Shown so you can try the filter.', 39.462, -98.214, 7, 3.4],
  ['Riverbend Municipal', 'Heron Lake', 3.8, 1890, 'Public', 7, [58, 49, 36], 18, 70, 6120, 115, 'Yes', 'Yes', 'The busy city course, and the best price.', 39.604, -98.392, 21, 13.7],
  ['Little Heron Par 3', 'Heron Lake', 4.5, 400, 'Public', 14, [32, 28, 24], 18, 54, 2480, null, 'Yes', 'No', 'Short. Fun for an extra round.', 39.626, -98.421, 25, 16.5],
  ['Marigold Nine', 'Sandy Fork', 3.9, 210, 'Public', 7, [41, 36, 28], 9, 35, 2960, 112, 'Yes', 'No', 'Nine holes.', 39.351, -98.038, 25, 16.8]
];
// Scorecards: a line for par, handicap and each tee
const LINES = [['Black', 1, 73.1, 131], ['Blue', .93, 70.6, 125], ['White', .86, 68, 118], ['Gold', .74, 65.2, 109]], NINES = { North: [[4, 4, 3, 5, 4, 4, 3, 5, 4], [385, 400, 170, 520, 375, 410, 180, 515, 365]], South: [[4, 3, 5, 4, 4, 5, 3, 4, 4], [390, 165, 510, 380, 395, 505, 175, 370, 400]], West: [[5, 4, 4, 3, 4, 4, 3, 4, 5], [500, 360, 385, 160, 395, 370, 175, 385, 520]] }, ORDER = [5, 1, 17, 3, 13, 7, 15, 9, 11];
const scorecard = (course, card, par, hcp, yards, off = 0) => [[course, card, 'Par', ...par, '', '', 'Made-up numbers'], [course, card, 'Handicap', ...hcp], ...LINES.map(([t, x, r, s]) => [course, card, t, ...yards.map(y => Math.round(y * x)), r - off, s - off * 5])];
const CARDS = [
  ...scorecard('Heron Lake Golf Club', '', [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5], [7, 3, 15, 5, 9, 17, 1, 11, 13, 8, 16, 4, 2, 12, 6, 18, 14, 10], [410, 545, 185, 430, 395, 170, 440, 560, 385, 400, 190, 425, 530, 380, 415, 165, 390, 535]),
  ...[['North', 'South'], ['South', 'West'], ['West', 'North']].flatMap(([a, b]) => scorecard('Larkspur Hills (27 holes)', `${a} + ${b}`, [...NINES[a][0], ...NINES[b][0]], [...ORDER, ...ORDER.map(n => n + 1)], [...NINES[a][1], ...NINES[b][1]], 1))
];
export function sample(now = new Date()) {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 49); first.setDate(first.getDate() + (5 - first.getDay() + 7) % 7); // a Friday
  const away = Math.round((first - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5), days = [0, 1, 2].map(n => new Date(first.getFullYear(), first.getMonth(), first.getDate() + n));
  const say = (d, o) => d.toLocaleDateString('en-US', o), md = { month: 'short', day: 'numeric' }, last = days[2], live = c => c[5] >= away, basis = c => live(c) ? 'Live, your dates' : 'Sample estimate';
  const dates = `${say(first, md)}–${last.getMonth() === first.getMonth() ? last.getDate() : say(last, md)}, ${last.getFullYear()}`, times = ['morning', 'noon–2', 'after 2'];
  return { title: 'Sample courses', tabs: {
    'Courses': [['Sample courses'], [`Prices are for ${dates}. Checked ${say(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5), { ...md, year: 'numeric' })}.`], ['Staying at: Juniper Falls Lodge (39.5, -98.2)'], ['Rank', 'Course', 'City', 'State', 'Golfer rating', 'Reviews', 'From: morning', 'From: noon–2', 'From: after 2 pm', 'Price basis', 'Booking status', 'Phone', 'Days out to book', 'Why it ranks here'],
      ...COURSES.map((c, i) => [i + 1, c[0], c[1], 'Sample State', c[2], c[3], ...c[6], basis(c), live(c) ? 'Open now' : 'Not open yet', `555-555-01${String(i + 10)}`, c[5], c[13]])],
    'Prices by day': [['Course', ...days.flatMap(d => times.map(t => `${say(d, { weekday: 'short' })} ${d.getDate()} ${t}`)), 'Price basis'],
      ...COURSES.map((c, i) => [c[0], ...[0, 15, 5].flatMap((more, d) => c[6].map((p, t) => !live(c) || p === null || (i === 3 && d === 1 && !t) ? null : p + more)), basis(c)])],
    'Course details': [['Course', 'Access', 'Holes', 'Par', 'Back tee yards', 'Back tee slope', 'Cart', 'Walking allowed', 'Driving range', 'Latitude', 'Longitude', 'Drive minutes', 'Drive miles'], ...COURSES.map(c => [c[0], c[4], c[7], c[8], c[9], c[10], c[11] === 'No' ? 'Required' : 'Optional', c[11], c[12], ...c.slice(14)])],
    'Booking policies': [['Course', 'Prepaid?', 'Cancellation'], ...COURSES.map((c, i) => [c[0], i % 3 ? 'No' : 'Yes, in full online', i % 3 ? 'Cancel 24 hours ahead' : 'No refunds within 48 hours'])],
    'Scorecards': [['Course', 'Card', 'Row', ...Array.from({ length: 18 }, (_, i) => i + 1), 'Rating', 'Slope', 'Source'], ...CARDS]
  } };
}
