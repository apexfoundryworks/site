// Everything the app does, for the Features window: what each feature is, its pictures, and where it lives.
// The pictures are in pictures/, as <id>-mac.webp and <id>-phone.webp. tests/pictures.mjs takes them all again.
// A feature: name, what it does, id, more about it, its Help topic. owner: only the trip owner can use it. sheet: needs a Google Sheet.
// to: a screen of its own. since: the version it came in, for the New tag. steps: [picture, caption] for the harder ones
export const FEATURES = [
  ['start', 'Location', [
    { name: 'What’s new since your last visit', what: 'Votes, notes, tee times and more that changed while you were away', id: 'news', sheet: true, since: 1.23, more: 'It shows once, until you click Got it. Your own changes aren’t in it.', help: 'needs' },
    { name: 'Needs you', what: 'What’s left for you to do, and a list of your own to check off', id: 'needs', since: 1.21, more: 'The app adds items from your trip, such as votes left or a round to book, and takes them away once they’re done. In the app, only you see the ones you type.', help: 'needs' },
    { name: 'Course list', what: 'Open an Excel file, or try the sample courses', id: 'course-list', more: 'Choose the Excel file Claude made for your trip, or connect a Google Sheet to share the list with your group.', help: 'list' },
    { name: 'Vote as a group', what: 'Connect a Google Sheet so everyone shares one list', id: 'sheet', owner: true, to: 'setup', more: 'You do this once, on a computer, in about five minutes. Your golfers only open a link.', help: 'group', steps: [
      ['sheet-1', 'In this app, click <b>Copy the script</b>.'], ['sheet-2', 'In your Google Sheet, choose <b>Extensions</b>, then <b>Apps Script</b>. The script editor opens in a new tab.'], ['sheet-3', 'In that tab, select all the code and delete it. Paste the script, then click the save icon.'],
      ['sheet-4', 'Click <b>Deploy</b>, then <b>New deployment</b>. Choose <b>Web app</b> with the gear, and set who has access to <b>Anyone</b>.'], ['sheet-5', 'Click <b>Deploy</b>, allow access, and copy the <b>Web app</b> link.'], ['sheet-6', 'Back in this app, paste the link, type your name and click <b>Connect</b>.']] },
    { name: 'Add to Home Screen', what: 'On a phone or tablet, open your trip from an icon', id: 'home', more: 'Open your own link first, so the icon knows who you are.', help: 'devices', steps: [
      ['home-1', 'On <b>Location</b>, tap <b>Add to Home Screen</b>.'], ['home-2', 'On an iPhone or iPad, the app shows the steps and points to the browser’s menu button. On Android, tap <b>Install</b> and you’re done.'], ['home-3', 'Tap <b>Share</b>, scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.']] },
    { name: 'My trips', what: 'Switch trips, and look back at past ones', id: 'trips', to: 'trips', more: 'Every trip you open on this device is listed here, with its own courses, golfers and votes.', help: 'trips' },
    { name: 'Plan a new trip', what: 'Answer a few questions or use the starter file, and have Claude find the courses', id: 'new-trip', to: 'newtrip', more: 'The form turns your answers into a request. Paste it into Claude, and you get back an Excel file that opens here.', help: 'list' },
    { name: 'Add a course', what: 'Put one that isn’t listed in your sheet', id: 'add-course', owner: true, sheet: true, to: 'add', more: 'Only the name and city are required. Everyone in the group sees the course after they reload.', help: 'add' },
    { name: 'State, cities and first day', what: 'Choose where and when you’re playing', id: 'where', more: 'Cities you leave out are hidden on the other screens. The first day sets when each course’s tee times open.', help: 'narrow' },
    { name: 'Where you’re staying', what: 'See it in Google Maps, and get the drive to each course', id: 'staying', owner: true, sheet: true, more: 'Type the address and click Get drive times. The drive then shows with every course, and your golfers can see the address.', help: 'group' }]],
  ['list', 'Narrow down', [
    { name: 'Search', what: 'Find a course by name or city. It’s on Go through too', id: 'search', since: 1.15, more: 'Type part of a name or city. The app says if your filters are hiding a match.', help: 'narrow' },
    { name: 'Filters', what: 'City, drive, price, day, course type, rating, difficulty, votes and more', id: 'filters', since: 1.15, more: 'The list changes as you choose. Clear filters brings everything back except private courses.', help: 'narrow' },
    { name: 'Saved filters', what: 'Name a set of filters and go back to it in one tap', id: 'saved-filters', since: 1.18, more: 'With a Google Sheet they follow you to your other devices. In the app, only you see them.', help: 'narrow' },
    { name: 'My limits', what: 'Your top price, longest drive and more, so the group sees which courses fit everyone', id: 'limits', sheet: true, since: 1.18, more: 'Each course says how many golfers it fits, and why it doesn’t fit the others. Everyone in the group can see your limits.', help: 'limits' },
    { name: 'Sorting', what: 'By price, rating, drive, booking date or your vote', id: 'sorting', more: 'Choose from Sort by, or click a heading on a computer. Click it again to turn the order around.', help: 'narrow' },
    { name: 'Map', what: 'See which courses are close together', id: 'map', more: 'Courses need a location, which comes with the drive times. Tap a dot to see the course.', help: 'narrow' },
    { name: 'Booking dates', what: 'When each course opens, and how many days out', id: 'booking', more: 'Green means you can book now. Otherwise you see the day its tee times open for your trip.', help: 'after' },
    { name: 'Price age', what: 'When prices were last checked. Old ones are flagged', id: 'price-age', more: 'Prices change, so check again with the course before you book.', help: 'after' }]],
  ['review', 'Go through', [
    { name: 'Vote', what: 'Yes, Maybe or No, one course at a time', id: 'vote', more: 'Each vote moves you to the next course. Change your mind any time by choosing another answer.', help: 'link' },
    { name: 'Notes', what: 'Say why, in a few words', id: 'notes', more: 'Your group sees your note beside your vote.', help: 'link' },
    { name: 'Scorecard', what: 'Yards, par and handicap for each hole, from the tees you choose', id: 'scorecard', more: 'Courses with 27 holes let you choose which nines. Your list needs a Scorecards tab for this.', help: 'scorecards' },
    { name: 'Course details', what: 'Tap a course’s name anywhere to see its website, prices, policies and directions', id: 'details', more: 'Everything your list says about a course is on one page, with links to its website and tee times.', help: 'narrow' },
    { name: 'Courses nearby', what: 'Others within 8 miles', id: 'nearby', more: 'Handy for a day with two rounds.', help: 'narrow' },
    { name: 'Mark a price as checked', what: 'After you confirm it with the course', id: 'checked', owner: true, sheet: true, more: 'Click I checked it today, and the group sees the new date.', help: 'after' }]],
  ['picks', 'Picks', [
    { name: 'Everyone’s votes', what: 'Votes and notes, with the favorites first', id: 'votes', more: 'A course shows up here as soon as anyone says yes or maybe.', help: 'link' },
    { name: 'Who still has to vote', what: 'And how many picks they have left', id: 'waiting', sheet: true, more: 'If you have some left, Vote on them takes you through only those.', help: 'after' },
    { name: 'Vote-by date', what: 'A deadline every golfer sees', id: 'vote-by', owner: true, sheet: true, more: 'The date shows at the top of each golfer’s screen until they’ve voted on every pick.', help: 'after' },
    { name: 'Invite golfers', what: 'Add a golfer and send their private link', id: 'invite', owner: true, sheet: true, to: 'group', more: 'Each golfer gets a link of their own, so nobody can vote under another name.', help: 'group', steps: [
      ['invite-1', 'On <b>Picks</b>, click <b>Invite golfers</b>.'], ['invite-2', 'Type a golfer’s name and click <b>Add</b>.'], ['invite-3', 'Click <b>Copy link</b> beside their name, and send it only to them.']] },
    { name: 'Booking reminders', what: 'In your calendar for the day a course opens', id: 'reminders', more: 'The reminder goes off at 7 am on the day tee times open, with the course’s phone number.', help: 'after' },
    { name: 'Print or save to Excel', what: 'Keep a copy of your picks', id: 'print', more: 'The Excel file has your picks with everyone’s votes, notes and prices.', help: 'narrow' }]],
  ['plan', 'Day plan', [
    { name: 'Trip calendar', what: 'Each day’s tee times, who’s playing, when to leave and the confirmation number', id: 'calendar', to: 'calendar', since: 1.15, more: 'Golfers always see this view. The trip owner can switch between it and editing.', help: 'plan' },
    { name: 'Today screen', what: 'During the trip: the tee time, when to leave, directions and the confirmation number', id: 'today', to: 'today', since: 1.17, more: 'On the days of the trip, the app opens here. Before that, it shows your next golf day.', help: 'today' },
    { name: 'Works without a signal', what: 'Opens with your trip as it was last time, tee times and scorecards included', id: 'offline', to: 'calendar', since: 1.23, more: 'Open the app once with a signal before you leave. Without one you can look at everything, but votes and changes wait until you’re connected.', help: 'today' },
    { name: 'Weather and sunset', what: 'The forecast for each tee time, from two weeks ahead, and whether you’ll finish before dark', id: 'weather', to: 'calendar', since: 1.17, more: 'It covers the hours you’ll be playing. Sunset is there from the start.', help: 'today' },
    { name: 'Plan each day', what: 'Courses, tee times, costs and what’s booked', id: 'plan', owner: true, to: 'edit', more: 'Choose a course for each day, and type in the tee time and cost as you book.', help: 'days' },
    { name: 'Fill in from votes', what: 'Puts the favorites on empty days at the lowest price', id: 'fill', owner: true, to: 'edit', more: 'It uses the courses with the most yes votes, and leaves the days you’ve already planned alone.', help: 'days' },
    { name: 'Tee times in your calendar', what: 'Once a round is booked', id: 'tee-times', to: 'calendar', more: 'Add one or all of them to Apple Calendar, Outlook or Google Calendar.', help: 'plan' },
    { name: 'Copy or share the plan', what: 'As text for your group chat', id: 'share', more: 'It leaves out confirmation numbers and private links.', help: 'days' },
    { name: 'Cost per golfer', what: 'For the whole trip', id: 'cost', more: 'It uses the price in your list until the real cost is typed in. A ~ means an estimate.', help: 'days' },
    { name: 'Who owes what', what: 'When one golfer pays for a round', id: 'owes', sheet: true, more: 'The app only keeps track. It doesn’t move any money.', help: 'days' }]]
];
