# Golf Trip Planner: design

**Live:** https://apexfoundryworks.com/golf-trip/ · **Directions for golfers:** [how-to.html](https://apexfoundryworks.com/golf-trip/how-to.html)

A web page for choosing where to play on a golf trip. It takes a list of courses, narrows it by city, price, day and rating, collects a Yes, Maybe or No from each golfer, and turns the winners into a day-by-day plan. It runs on Mac, iPad and iPhone with nothing to install and no account for golfers.

![Narrow down: filters on the left, and a table of courses with prices by day and vote buttons](docs/narrow-down.png)

The courses, towns and golfers in every picture here are made up.

## Contents

- [Goals](#goals)
- [How it works](#how-it-works)
- [The screens](#the-screens)
- [Course list format](#course-list-format)
- [Prices and booking dates](#prices-and-booking-dates)
- [How votes are saved](#how-votes-are-saved)
- [What stays when you close the app](#what-stays-when-you-close-the-app)
- [The Google Sheet](#the-google-sheet)
- [Changing the sheet safely](#changing-the-sheet-safely)
- [Drive times and the map](#drive-times-and-the-map)
- [Privacy and security](#privacy-and-security)
- [Design choices](#design-choices)
- [Look and layout](#look-and-layout)
- [Files](#files)
- [Changing the app](#changing-the-app)
- [Known limits](#known-limits)

## Goals

- **Any destination.** The app holds no real courses. Each trip brings its own list.
- **One trip, one group.** Each group sees only its own courses and votes.
- **Easy for golfers.** They open their own link and vote.
- **Free to run.** There is no server or database to pay for or look after.

It doesn't book tee times or look up prices. It shows what is in the list, links to the course, and can put a reminder in your calendar.

## How it works

![The starter file goes to Claude, which makes the trip workbook. The workbook is opened in one browser, or put in a Google Sheet that the whole group votes in](docs/how-it-works.svg)

1. **Make the list.** The trip owner fills in `golf-trip-starter.xlsx` with the city, state and dates, and attaches it to a chat with Claude. The file's own tabs hold the research instructions and the columns to fill. Courses can also be typed in by hand.
2. **Load it.** On your own, choose the Excel file. The browser reads it, and nothing is uploaded. For a group, put the workbook in a Google Sheet and connect it.
3. **Vote.** On your own, votes stay in that browser. For a group, they go to the owner's Google Sheet.
4. **Plan.** Put the winning courses on each day, with tee times and costs.

Someone who just visits the page gets 12 sample courses from `sample.js`, for a trip that is always seven to eight weeks away.

## The screens

### Location

Choose the course list, state, cities and first day of the trip. The trip owner also enters where the group is staying.

![Location: the course list and starter file on the left, state and cities on the right](docs/location.png)

### Narrow down

Filter by city, course type, price, rating, on sale now, full-length, walking and driving range, and sort by any column. The picture is at the top of this page. To start with, private courses are hidden and the price limit is $200. Prices over the limit turn gray.

**Show map** swaps the table for a map of the same courses, around where you're staying.

![The map: numbered courses on distance rings around the stay, with a list beside it](docs/map.png)

The price limit applies to one time of day. With **Any day**, a course stays if at least one day is under the limit.

### Go through

See one course at a time, with its prices, policies, tees, phone number and links. Voting moves on to the next course. It uses the filters and order from Narrow down. A golfer can add a note of up to 200 characters, such as "too far", which the group sees beside the votes. Courses within 8 miles are listed as nearby.

![Go through: one course with its price table and details, and large Yes, Maybe and No buttons](docs/go-through.png)

### Picks

Every course with a Yes or Maybe, with each golfer's vote and notes, the cost of your Yes picks and what to book next. From here you can print or save to Excel, and the trip owner can invite golfers.

**Who still has to vote** lists every golfer and how many picks they have left. A golfer's own row has a **Vote on them** button that goes straight to those courses.

![Picks: courses in order of votes, showing who still has to vote, each golfer's votes and their notes](docs/picks.png)

### Day plan

Each day of the trip, with its courses, tee times, costs and a **Booked** box.

![Day plan: one card per day, then the cost per golfer and what to book next](docs/day-plan.png)

- **Fill in from votes** puts the top courses by votes on the empty days, in the order with the lowest total price.
- A cost left blank uses the list's price for that day and time. Type in the real one after booking.
- In a group, only the trip owner can change the plan. Golfers see it.
- **Next to book** is on this screen and on Picks. A course that hasn't opened yet can go in your calendar as a file (Apple Calendar or Outlook) or a Google Calendar link. The reminder is at 7 am on the opening day, and the file adds one the day before.

### On a phone

The filters fold away and each table row becomes a card.

![Narrow down, Go through and Day plan on a phone](docs/phone.png)

## Course list format

`readList()` in `lists.js` turns an Excel file or a Google Sheet into the same shape, so the rest of the app doesn't care where the list came from.

| Tab | What the app takes from it |
|---|---|
| `Courses` | Name, city, state, rating, average prices, booking status, phone, days out to book |
| `Prices by day` | A price for each day and time. Headings such as `Wed 24 morning` set the days |
| `Course details` | Access type, holes, par, tees, cart, walking, driving range. Optional: `Latitude`, `Longitude`, `Drive minutes`, `Drive miles` |
| `Booking policies` | Prepaid and cancellation rules |

- Only a column headed **Course** is required. The headings can be on any of the first 15 rows.
- Columns are found by heading, so their order doesn't matter.
- Tabs are joined by course name, not by row, so any tab can be sorted on its own.
- The first day of the trip comes from a date range such as `Feb 19–21, 2027` near the top of a tab. It can be changed on Location.
- `Staying at: Hotel, City (33.72, -116.37)` near the top of a tab sets where the group is staying. Lists without it still load.
- The starter file's **Column guide** tab explains every column.

## Prices and booking dates

- **On your dates:** when `Price basis` starts with "Live", the app shows that course's prices from `Prices by day`.
- **Estimates:** otherwise it shows the average prices from `Courses` for every day, marked with **~**.
- **Opening date:** the day the course is planned for, or else the first day of the trip, minus `Days out to book`. A course without that number says "Ask the course".

Prices are as old as the list. Nothing refreshes them.

## How votes are saved

![A golfer's tap is checked by the script and kept in the Votes tab, then shown to everyone. Without a sheet, the vote stays in one browser](docs/how-votes-are-saved.svg)

**In a group**, a vote takes these steps:

1. The golfer taps Yes, Maybe or No, and the app shows it at once.
2. The app sends the vote to the script in the owner's Google Sheet, with the private key from that golfer's link.
3. The script looks the key up in the **Golfers** tab. The name on the vote comes from there, not from the app, so nobody can vote as someone else without their link.
4. The script writes one row in the **Votes** tab: golfer, course, vote, when it changed, and note. Voting again changes that row. Removing a vote clears it, and keeps the note.
5. Everyone else's app asks for changes every 30 seconds, and when they come back to the page.

Changes are made one at a time, so two golfers voting at once can't overwrite each other. If a vote doesn't reach the sheet, the app takes it back and says so. A note's words stay in the box to try again.

**On your own**, the vote goes into that browser's storage (`localStorage`) and nowhere else.

## What stays when you close the app

| | With a Google Sheet | On your own |
|---|---|---|
| Votes and notes | Yes, in the sheet | Yes, in the same browser |
| Day plan | Yes, in the sheet | Yes, in the same browser |
| Course list | Yes, in the sheet | Yes, in the same browser |
| Filters, sorting and cities | Yes, in the same browser | Yes, in the same browser |
| On another phone or computer | Yes, by opening your own link there | No |
| After clearing browser data, or closing a private window | Yes, by opening your own link again | No |
| Something typed but not saved | No | No |

Safari also clears a site's storage after seven days of Safari use without a visit to the site ([WebKit's explanation](https://webkit.org/?p=10218)). With a Google Sheet that only means opening your link again. On your own it can lose the votes, so use **Save to Excel** on Picks to keep a copy.

The storage keys start with `golftrip.`: `me` (your name), `src` (which list was open last), `file` (the last Excel list), `key:…` (your private key for a sheet), and `trip:…`, `votes:…` and `plan:…` for each list.

## The Google Sheet

The owner pastes `sheet-script.js` into Apps Script and deploys it as a web app. The app talks to it directly. The script adds these tabs when they are first needed, and writes to no others:

| Tab | Columns |
|---|---|
| `Golfers` | Golfer, Link, Owner |
| `Votes` | Golfer, Course, Vote, Changed, Note |
| `Day plan` | Day, Time, Course, Cost, Booked |
| `Drive times` | Course, Minutes, Miles, Latitude, Longitude, From |

If the sheet already has a tab with one of those names and other headings, the script leaves it alone and asks the owner to rename it.

- **Owner:** the first person to connect a new sheet becomes its owner. They add golfers, and each one gets a link ending in a random 32-character key.
- **Read:** `GET ?key=…` returns the four course tabs and the group's votes, notes, plan and drive times. `GET ?key=…&votes=1` leaves out the course tabs and drive times.
- **Write:** `POST { key, … }` with one of `course` (plus `vote` or `note`), `plan`, `add`, `renew`, `remove` or `stay`. All but the first are for the owner only.
- **Removing a golfer** stops their link and hides their votes. Adding the same name again brings the votes back.

## Changing the sheet safely

The owner connects the sheet once. After that, the app does the saving, and the sheet only needs opening to change course information. The app reads the change the next time it's opened or reloaded. Golfers get the same advice under **Help** in the app.

| Safe to do | Leave as it is |
|---|---|
| Update prices and facts. Change prices on `Prices by day`, because those on `Courses` are usually formulas that fill in from there | The four course tab names |
| Change colors, and resize rows or columns | Headings, especially `Course` and the days, within the top 15 rows |
| Add, move or hide columns. Extra ones are ignored | Course names once voting starts, because votes are matched to the name. Spell each the same on every tab |
| Change formulas. The app reads the result a cell shows | The app's own tabs: `Golfers`, `Votes`, `Day plan` and `Drive times` |

- **Sort in the app, not in the sheet.** Sorting in the app never changes the sheet. Sorting a tab whose formulas point to rows on another tab can put prices beside the wrong course. Files made from the current starter file look courses up by name, so they are meant to be safe to sort.
- **Fix cells that show `#REF!` or `#N/A`.** That price or fact will be missing or wrong in the app.

## Drive times and the map

The owner types an address on Location. The script asks Google Maps for the drive to each course, ten courses at a time, and keeps the answers in **Drive times** so nothing is looked up twice. Google allows a personal account about 1,000 lookups a day.

On your own, drive times and the map come from the optional columns in the workbook. The starter file asks Claude to fill them in.

The map is drawn by the app from each course's location, with rings for straight-line miles. It loads no map pictures from anyone, so it shows no roads. Courses too close together to tell apart share one number.

## Privacy and security

- The website never receives a course list or a vote. It only serves files.
- A golfer's link works like a key. Whoever has it can read the course tabs, votes, notes, plan and where the group is staying, and can vote as that golfer.
- If a link gets out, the owner chooses **New link** for that golfer, and the old one stops working.
- The app takes the key out of the address bar, so copying the address doesn't give it away.
- All the links are in the sheet's **Golfers** tab. Anyone who can open the sheet can see them.
- The script hands out only the four course tabs and its own tabs. Other tabs stay private.
- Names must start with a letter, and notes can't start with a formula sign, so neither can run as a formula in the sheet.
- The stay address goes to Google Maps, through the owner's own Google account.
- This repository is public. Don't commit golfer names, votes, golfers' links or a real course list.

## Design choices

| Choice | Why | What it costs |
|---|---|---|
| Votes in the owner's Google Sheet, not a database | Free, the owner keeps the data, and every group is separate | About five minutes of setup, and a warning from Google about an unchecked script |
| A private link for each golfer, not accounts | Golfers can vote right away, and only as themselves | The owner sends a link to each golfer, not one to the group |
| Only the owner changes the day plan | No two people undo each other's tee times | Golfers ask the owner for changes |
| A simple map the app draws | No map key, cost or outside tracking | No roads |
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
| `app.js` | Screens, filters, votes, day plan, map and reminders |
| `lists.js` | Reads course lists, and reads and writes Excel files |
| `sample.js` | The made-up courses |
| `sheet-script.js` | The script a trip owner pastes into Apps Script |
| `golf-trip-starter.xlsx` | The blank file for a new trip |
| `how-to.html`, `starter.png` | Directions for golfers, opened from **Help** |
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
3. If you change `sheet-script.js`, owners keep their old copy until they paste in the new one and deploy a new version, so the app has to keep working with both. If it can't, raise the `v` number in the script and in `ask()` in `app.js`, and the app tells the owner to update.
4. If a screen changes, update its picture in `docs/`, using the sample courses.

Merging to `main` publishes the change.

## Known limits

- Group voting and drive times have been tested with a pretend Google Sheet and Google Maps, not yet with the real ones.
- It needs a connection to open. There is no offline copy.
- It shows one state at a time.
- Votes don't move between browsers, or from a browser to a sheet.
- The app on an iPhone Home Screen has its own storage, so a golfer's link opened in Safari doesn't carry over to it.
- The Votes tab stops taking new votes at 5,000 rows.
