/**
 * Golf Stats: lets the app read the courses and scorecards in this Google Sheet.
 * It only reads two tabs, Scorecards and Courses. It never changes anything.
 * Anyone with the Web app link can read those two tabs, so share it only with people you golf with.
 * @OnlyCurrentDoc
 */
function doGet() {
  const book = SpreadsheetApp.getActiveSpreadsheet(), tabs = {};
  ['Scorecards', 'Courses'].forEach(function (name) {
    const tab = book.getSheetByName(name);
    if (tab && tab.getLastRow()) tabs[name] = tab.getDataRange().getValues();
  });
  return ContentService.createTextOutput(JSON.stringify({ app: 'golf-stats-sheet', v: 1, title: book.getName(), tabs: tabs }))
    .setMimeType(ContentService.MimeType.JSON);
}
