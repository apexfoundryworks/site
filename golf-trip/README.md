# Golf Trip Planner: design

**Live:** https://apexfoundryworks.com/golf-trip/ · **Directions for golfers:** [how-to.html](https://apexfoundryworks.com/golf-trip/how-to.html)

A web page for choosing where to play on a golf trip. It takes a list of courses, narrows it by city, price, day and rating, and collects a Yes, Maybe or No from each golfer. It runs on Mac, iPad and iPhone with nothing to install and no account for golfers.

![Narrow down: filters on the left, and a table of courses with prices by day and vote buttons](docs/narrow-down.png)

The courses, towns and golfers in every picture here are made up.

## Contents

- [Goals](#goals)
- [How it works](#how-it-works)
- [The four screens](#the-four-screens)
- [Course list format](#course-list-format)
- [Prices and booking dates](#prices-and-booking-dates)
- [Votes](#votes)
- [Privacy and security](#privacy-and-security)
- [Design choices](#design-choices)
- [Look and layout](#look-and-layout)
- [Files](#files)
- [Changing the app](#changing-the-app)
- [Known limits](#known-limits)

## Goals

- **Any destination.** The app holds no real courses. Each trip brings its own list.
- **One trip, one group.** Each group sees only its own courses and votes.
- **Easy for golfers.** They open a link, type a name and vote.
- **Free to run.** There is no server or database to pay for or look after.

It doesn't book tee times or look up prices. It shows what is in the list and links to the course.

## How it works

![The starter file goes to Claude, which makes the trip workbook. The workbook is opened in one browser, or put in a Google Sheet that the whole group votes in](docs/how-it-works.svg)

1. **Make the list.** The trip owner fills in `golf-trip-starter.xlsx` with the city, state and dates, and attaches it to a chat with Claude. The file's own tabs hold the research instructions and the columns to fill. Courses can also be typed in by hand.
2. **Load it.** On your own, choose the Excel file. The browser reads it, and nothing is uploaded. For a group, put the workbook in a Google Sheet and connect it.
3. **Vote.** On your own, votes stay in that browser. For a group, they go to a **Votes** tab in the owner's Google Sheet.

Someone who just visits the page gets 12 sample courses from `sample.js`, for a trip that is always seven to eight weeks away.

## The four screens

### Location

Choose the course list, state, cities and first day of the trip.

![Location: the course list and starter file on the left, state and cities on the right](docs/location.png)

### Narrow down

Filter by city, course type, price, rating, on sale now, full-length, walking and driving range, and sort by any column. The picture is at the top of this page. To start with, private courses are hidden and the price limit is $200. Prices over the limit turn gray.

The price limit applies to one time of day. With **Any day**, a course stays if at least one day is under the limit.

### Go through

See one course at a time, with its prices, policies, tees, phone number and links. Voting moves on to the next course. It uses the filters and order from Narrow down.

![Go through: one course with its price table and details, and large Yes, Maybe and No buttons](docs/go-through.png)

### Picks

Every course with a Yes or Maybe, with each golfer's vote, the cost of your Yes picks and what to book next. From here you can invite golfers, print, or save to Excel.

![Picks: courses in order of votes, showing who voted Yes and who voted Maybe](docs/picks.png)

### On a phone

The filters fold away and each table row becomes a card.

![Narrow down, Go through and Picks on a phone](docs/phone.png)

## Course list format

`readList()` in `lists.js` turns an Excel file or a Google Sheet into the same shape, so the rest of the app doesn't care where the list came from.

| Tab | What the app takes from it |
|---|---|
| `Courses` | Name, city, state, rating, average prices, booking status, phone, days out to book |
| `Prices by day` | A price for each day and time. Headings such as `Wed 24 morning` set the days |
| `Course details` | Access type, holes, par, tees, cart, walking, driving range |
| `Booking policies` | Prepaid and cancellation rules |

- Only a column headed **Course** is required. The headings can be on any of the first 15 rows.
- Columns are found by heading, so their order doesn't matter.
- Tabs are joined by course name, not by row, so any tab can be sorted on its own.
- The first day of the trip comes from a date range such as `Feb 19–21, 2027` near the top of a tab. It can be changed on Location.
- The starter file's **Column guide** tab explains every column.

## Prices and booking dates

- **On your dates:** when `Price basis` starts with "Live", the app shows that course's prices from `Prices by day`.
- **Estimates:** otherwise it shows the average prices from `Courses` for every day, marked with **~**.
- **Opening date:** the first day of the trip minus `Days out to book`. A course without that number says "Ask the course".

Prices are as old as the list. Nothing refreshes them.

## Votes

| | On your own | As a group |
|---|---|---|
| Course list from | Excel file or the samples | The owner's Google Sheet |
| Votes saved in | That browser's `localStorage` | The sheet's **Votes** tab |
| Who sees them | Only you, in that browser | Anyone with the invite link |

For a group, the owner pastes `sheet-script.js` into Apps Script and deploys it as a web app. The app then talks to it directly:

- **Read:** `GET` returns the four course tabs and the votes. `GET ?votes=1` returns only the votes. The app asks for those every 30 seconds while the page is showing, and when a golfer comes back to it.
- **Write:** `POST { golfer, course, vote }` changes one vote, and an empty vote removes it. The script takes a lock, so two golfers voting at once can't overwrite each other.
- **On screen:** a vote shows at once. If it doesn't reach the sheet, the app takes it back and says so.

A vote belongs to a name and a course. Upper and lower case count as the same name. Votes made before a sheet is connected don't move to it.

The app's `localStorage` keys start with `golftrip.`: `me` (your name), `src` (which list was open last), `file` (the last Excel list), and `trip:…` and `votes:…` for each list.

## Privacy and security

- The website never receives a course list or a vote. It only serves files.
- The invite link works like a key. There is no password, so anyone who has it can read the course tabs and votes, and can vote under any name.
- If a link gets out, the owner archives that deployment in Apps Script and makes a new one.
- The script hands out only the four course tabs and the votes. Other tabs stay private.
- The script writes only to **Votes**. It checks the course and vote, and names must start with a letter, so a name can't run as a formula in the sheet.
- This repository is public. Don't commit golfer names, votes, invite links or a real course list.

## Design choices

| Choice | Why | What it costs |
|---|---|---|
| Votes in the owner's Google Sheet, not a database | Free, the owner keeps the data, and every group is separate | About five minutes of setup, and a warning from Google about an unchecked script |
| Names instead of accounts | Golfers can vote from a link right away | Anyone with the link can vote as anyone |
| A workbook as the course list | Works for any place, and can be edited in Excel or Google Sheets | Prices are a snapshot |
| Claude does the research outside the app | No AI keys or running costs in a public page | The owner needs a Claude account, or types the list in |
| Made-up sample courses | Visitors can try everything without seeing anyone's trip | A real trip starts with loading a file |
| Plain JavaScript, no build step or libraries | The files in this folder are what runs | `lists.js` reads and writes `.xlsx` files with its own code |

## Look and layout

- **Type:** Barlow for text and Barlow Condensed for titles, served from `fonts/`.
- **Color:** dark green `#17402f` for the bar, pale green `#f1f5f2` behind, and burnt orange `#a8480b` for the main button.
- **Votes:** green for Yes, orange for Maybe and gray for No, always with the word as well.
- **Sizes:** above 1120 px, the filters and table sit side by side. At 1120 px and below, the filters fold and rows become cards, two across from 620 px.
- **Print:** Picks prints in landscape, without the buttons.

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css` | The page and its styles |
| `app.js` | Screens, filters, sorting and votes |
| `lists.js` | Reads course lists, and reads and writes Excel files |
| `sample.js` | The made-up courses |
| `sheet-script.js` | The script a trip owner pastes into Apps Script |
| `golf-trip-starter.xlsx` | The blank file for a new trip |
| `how-to.html`, `starter.png` | Directions for golfers |
| `manifest.webmanifest`, `icons/` | Home Screen icon and name |
| `tests/smoke.mjs` | Checks the main steps in a real browser |
| `docs/` | The pictures in this document |

## Changing the app

```
cd golf-trip/tests && npm install && npx playwright install chromium
npm test
```

The test runs `sheet-script.js` against a pretend Google Sheet, and saves Mac and phone screenshots in `tests/out/`. It also runs on every pull request that touches this folder.

1. Run the test, and look at the Mac and phone screenshots.
2. Raise `data-version` for `golf-trip` in the home page's `index.html`.
3. If you change `sheet-script.js`, owners keep their old copy until they paste in the new one, so the app has to keep working with both.
4. If a screen changes, update its picture in `docs/`, using the sample courses.

Merging to `main` publishes the change.

## Known limits

- Group voting has been tested with a pretend Google Sheet, not yet with a real one.
- It needs a connection to open. There is no offline copy.
- It shows one state at a time.
- Votes don't move between browsers, or from a browser to a sheet.
- The Votes tab stops taking new votes at 5,000 rows.
