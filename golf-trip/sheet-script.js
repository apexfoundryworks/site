/**
 * Golf Trip Planner: lets the web app read this sheet's courses and save votes.
 * It only ever writes to a tab named "Votes", which it adds the first time someone votes.
 * @OnlyCurrentDoc
 */
const TABS = ['Courses', 'Prices by day', 'Course details', 'Booking policies'];

function doGet(e) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const answer = { votes: readVotes_(book) };
  if (!(e && e.parameter && e.parameter.votes)) {
    answer.title = book.getName();
    answer.tabs = {};
    TABS.forEach(function (name) {
      const tab = book.getSheetByName(name);
      if (tab && tab.getLastRow()) answer.tabs[name] = readTab_(tab);
    });
  }
  return reply_(answer);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const ask = JSON.parse(e.postData.contents);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const golfer = String(ask.golfer || '').replace(/\s+/g, ' ').trim();
    const course = String(ask.course || '').trim();
    const vote = String(ask.vote || '');
    // Letters first, so that a name can never be read as a formula
    if (!/^[\p{L}][\p{L}\p{M}\p{N} .'’-]{0,29}$/u.test(golfer)) return reply_({ error: 'Please use a name that starts with a letter, up to 30 characters.' });
    if (['Yes', 'Maybe', 'No', ''].indexOf(vote) < 0) return reply_({ error: 'That vote was not understood.' });
    if (courseNames_(book).indexOf(course) < 0) return reply_({ error: 'That course is no longer in the sheet.' });

    let tab = book.getSheetByName('Votes');
    if (!tab) {
      tab = book.insertSheet('Votes', book.getNumSheets());
      tab.getRange(1, 1, 1, 4).setValues([['Golfer', 'Course', 'Vote', 'Changed']]).setFontWeight('bold');
      tab.setFrozenRows(1);
    }
    const rows = tab.getLastRow() > 1 ? tab.getRange(2, 1, tab.getLastRow() - 1, 3).getValues() : [];
    const at = rows.findIndex(function (r) { return same_(r[0], golfer) && String(r[1]) === course; });
    if (at < 0 && rows.length >= 5000) return reply_({ error: 'The Votes tab is full.' });
    if (at >= 0) tab.getRange(at + 2, 3, 1, 2).setValues([[vote, new Date()]]);
    else if (vote) tab.getRange(rows.length + 2, 1, 1, 4).setValues([[golfer, course, vote, new Date()]]);
    SpreadsheetApp.flush();
    return reply_({ votes: readVotes_(book) });
  } catch (err) {
    return reply_({ error: 'The sheet was busy. Please try again.' });
  } finally {
    lock.releaseLock();
  }
}

function same_(a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); }

function readVotes_(book) {
  const tab = book.getSheetByName('Votes');
  if (!tab || tab.getLastRow() < 2) return [];
  return tab.getRange(2, 1, tab.getLastRow() - 1, 3).getValues()
    .map(function (r) { return r.map(String); })
    .filter(function (r) { return r[0] && r[1] && r[2]; });
}

function courseNames_(book) {
  const tab = book.getSheetByName('Courses');
  if (!tab) return [];
  const rows = tab.getDataRange().getValues();
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c = rows[i].findIndex(function (v) { return same_(v, 'Course'); });
    if (c >= 0) return rows.slice(i + 1).map(function (r) { return String(r[c]).trim(); }).filter(String);
  }
  return [];
}

// Each cell is its value, or [value, link] when it is a link
function readTab_(tab) {
  const range = tab.getDataRange();
  const links = range.getRichTextValues();
  const formulas = range.getFormulas();
  return range.getValues().map(function (row, r) {
    return row.map(function (v, c) {
      const typed = /^=HYPERLINK\("([^"]+)"/i.exec(formulas[r][c]);
      const url = typed ? typed[1] : links[r][c] && links[r][c].getLinkUrl();
      const value = v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : v;
      return url ? [value, url] : value;
    });
  });
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
