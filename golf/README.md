# Golf Stats

**Live:** https://apexfoundryworks.com/golf/ · **Guide:** [HOW-TO-USE.md](HOW-TO-USE.md) (also built into `how-to.html`, opened from ⋯ → How to use)

Copied in December 2026 from `golf/` in [centerlinesports/platform](https://github.com/centerlinesports/platform) (commit c62d5ea, version 1.23). See [Kept from the first home](#kept-from-the-first-home) before renaming anything.

A free, phone-first golf stat tracker. Pick your course from a shared course list (Near me and search) or add it by hand. Enter each hole in two quick steps (score and fairway, then putts), and the app works out greens in regulation, scrambling, sand saves and the rest. It has a full scorecard for each round (Classic, Hole by hole or Picture style), trends over time, a handicap estimate, export/import, optional sync between devices and a printable scorecard. Works on iPhone, iPad and Mac, online or offline.

---

## Contents

- [Files](#files)
- [Layout by screen size](#layout-by-screen-size)
- [Data](#data)
- [Usage counts](#usage-counts)
- [Kept from the first home](#kept-from-the-first-home)
- [Shared course list](#shared-course-list)
  - [Online search (OpenGolfAPI)](#online-search-opengolfapi)
  - [A player's own Google Sheet](#a-players-own-google-sheet)
  - [Course layouts](#course-layouts)
  - [Two nines as one round](#two-nines-as-one-round)
  - [Admin editor and publish](#admin-editor-and-publish)
- [Playing partners, skins and Nassau](#playing-partners-skins-and-nassau)
- [Sync between devices](#sync-between-devices)
- [⋯ menu](#-menu)
- [Course quick fill](#course-quick-fill)
- [Clubs and GPS distances](#clubs-and-gps-distances)
- [Email round](#email-round)
- [Share image](#share-image)
- [Strokes gained (estimate)](#strokes-gained-estimate)
- [Handicap estimate](#handicap-estimate)
- [Charts](#charts)
- [Tests](#tests)

---

## Files

| File | What it is |
|---|---|
| `index.html` | The page: markup and all CSS (soft greens, rounded cards, big tap targets) |
| `golf.js` | All app logic in one plain script (no build, no libraries); it loads `gistsync.js` with a dynamic `import()` |
| `courselist.js` | Shared course list logic with no page access (`window.GolfCourses`): scorecard paste with a row per tee, map-link coordinates, haversine miles, checks, diff, and the GitHub publish. Loaded before `golf.js` |
| `layouts.js` | Draws course layouts as SVG from a map file (`window.GolfLayouts`), no page access. Loaded before `golf.js`, and in `APP_FILES` |
| `states.js` | State outlines for the Scorecard tab's map (`window.GolfStates`), from the U.S. Census Bureau's public domain boundaries. Loaded before `golf.js`, and in `APP_FILES` |
| `roundpdf.js` | The one-page PDF for Email round (`window.GolfPdf`), no page access and no library. Loaded before `golf.js`, and in `APP_FILES` |
| `layouts/` | One map file per course and `index.json`. ODbL data, see `layouts/README.md` |
| `sheet-script.js` | The Apps Script a player pastes into their own Google Sheet (read only, two tabs). The app shows it under **Connect a Google Sheet** |
| `courses.json` | The shared course list players pick from. Edited in the app by the admin (see below), not by hand |
| `backups/` | Created by the first publish: `courses-YYYYMMDD-HHMMSS.json`, the list as it was before each publish (newest 20 kept) |
| `gistsync.js` | The sync engine (encrypted secret gist). Started as a copy of `shared/gist-sync.js` in centerlinesports/platform; edit it here, and carry over fixes from there by hand |
| `helpchat.js` | The help chat (⋯ → Ask a question, or the ? key): answers questions from `how-to.html` on the device. Started as a copy of `shared/help-chat.js` there; edit it here |
| `installguide.js` | The 📲 Add to Home Screen guide: a blue bar on the start screen on phones and tablets in the browser, and ⋯ → Add to Home Screen. Android installs in one tap; iPhone and iPad get the taps for their iOS version. Started as a copy of `shared/install-guide.js` there; edit it here. It is in `APP_FILES` |
| `../assets/back-to-apps.js` | Not in this folder: the site's bar back to the homepage ("‹ Apex homepage", or "‹ Apex apps" when opened from the homepage app folder). Hidden when Golf Stats is opened from its own Home Screen icon |
| `sw.js` | Service worker: caches the app so it opens with no signal on the course, and tells the page when a new version is saved. Only the app files (`index.html`, `golf.js`, `courselist.js`) count as a new version, and the page also checks that the saved `golf.js` has a different `VERSION`; the guide and `helpchat.js` update quietly, so opening 💬 Ask a question never shows the popup. The page shows an **Update ready** popup (`showUpdate()` in `golf.js`): **Update now** reloads and a toast confirms the version; **Not now** waits for the next open |
| `manifest.webmanifest`, `icon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-maskable-512.png` | Home Screen app install (the 192 and maskable icons are for Android) |
| `HOW-TO-USE.md` → `how-to.html` | User guide. Edit the `.md`, then run `node golf/build.mjs` (uses `howto.mjs`) |
| `tests/smoke.mjs` | Playwright smoke tests at iPhone, iPad and Mac sizes (`ANDROID=1`: Chrome on two Android phones and an Android tablet) |

There is no app build step: `index.html`, `golf.js` and the other scripts are edited directly. `build.mjs` only regenerates `how-to.html`; CI runs `node golf/build.mjs --check`, which fails if it is out of date. For a release, change `VERSION` in `golf.js` and the `CACHE` name in `sw.js`. The service worker clears only caches named `golf-stats-…`, because MJ Finder and BoltForge keep theirs on the same address.

## Layout by screen size

- **iPhone (under 700 px):** one step at a time. Step 1 is score and fairway, step 2 is putts and extras. Bottom tab bar.
- **iPad (700 to 979 px):** steps 1 and 2 side by side, live round summary below. Top tabs.
- **Mac (980 px and up):** steps 1, 2 and the round summary as three cards side by side.

## Data

Stored in `localStorage` under one key, `clsGolf.v1` (small: about 2 KB per round). The app asks for persistent storage (`navigator.storage.persist()`).

```
{ v: 1, active: <round id or null>, lastBackup: <ms>,
  courses: [{ id, name, tees, rating, slope, holes: [{ par, yards, hcp }], updated, src? }],
  rounds:  [{ id, courseId, course: { name, tees, rating, slope, size }, date: "YYYY-MM-DD",
              holes: [{ n, par, yards, hcp, strokes, putts, fw, pen, sand, done, ps, tee, appr, shots }],
              players: [{ name, hcp }], hcp, games: { skins, skinAmt, nassau, nassauAmt, strokes },
              cur, finished, sample, updated }] }
```

- Each round keeps a **copy** of the course's name, rating, slope and hole pars, so editing or deleting a course never changes old scorecards.
- `fw` is `hit | left | right | short | null`; always `null` on par 3s.
- A hole counts toward stats only when `done` (set by **Next hole**, or when it's reopened and changed).
- **GIR is never stored**; it's derived: `strokes - putts <= par - 2`. Scrambling = missed GIR and par or better. Sand save = `sand` and par or better.
- **Export** writes `{ app: "centerline-golf", version, exported, courses, rounds }`. **Import** merges by `id`; on a clash the record with the newer `updated` wins.
- Another open tab's changes are picked up through the `storage` event.
- `players` are the other people in the group (up to 3, optional; older rounds simply have none). `h.ps` holds their scores in the same order; a missing value counts as par. Removing a player in **Players and games** drops their column and keeps the others' scores (matched by name).
- **Settings** (⋯ → Settings) live in a separate key, `clsGolf.settings`: `{ name, radius, art: 1-5, card: 'classic' | 'list' | 'picture', goals: { <key>: { on, t } }, sgBase: 'scratch' | 'bogey', bag: [clubs] }`. `card` is the scorecard style (`scorecard(r)` in `golf.js` draws all three; default classic). While a round is open (`!r.finished`) every style shows scores only; fairway, GIR and putts appear once the round is finished. `art` is the start-screen picture from the `ART` list in `golf.js` (default 5 = Scorecard). `goals` holds the targets for the `GOALS` list (score, putts, fw, gir, updn, three, pen; only putts < 32 is on by default). Goal results are computed, never stored: each round's stats are scaled to 18 holes and checked with `goalResults()`; rounds under 9 holes are skipped. They are per device and not part of Export/Import, so restoring a backup never changes someone's picture.

## Usage counts

Off. `STAT_CODE` in `golf.js` is empty, so nothing is sent and Settings shows no switch, which matches the Terms page ("no tracking or visitor stats"). To turn counts on, set a GoatCounter code there and update the Terms first. It would then count `/golf` when the app opens and `/golf/use/<name>` the first time in a visit that an action in `STAT_ACTS` is used, only on https://apexfoundryworks.com, and never with `navigator.webdriver`, Do Not Track or `settings.stats === false`. `window.golfStats` exposes it for tests.

## Kept from the first home

The app started at centerlinesports.app/golf. These names still say so on purpose, because backups and sync made there have to work here: `app: "centerline-golf"` in backups and sync files, the `clsGolf.*` localStorage keys, the gist file `golf-stats-sync.json` and its description, and the names inside `gistsync.js`.

localStorage belongs to one web address, so rounds move with a backup file or a sync setup link (HOW-TO-USE.md, "Moving from centerlinesports.app").

## Shared course list

`golf/courses.json` lists courses anyone can pick (**Courses → Find a course**, or from **Start a round**), so players don't type scorecards:

```
{ version: "2026-12-18T17:55Z", updated: "2026-12-18", customTees: ["Combo"],
  courses: [{ id: "aspen-meadows", name, city, state, lat, lon, holes: 18 | 9,
              par: [18], hcp: [18], tees: [{ name: "Blue", rating, slope, yards: [18] }] }] }
```

- **Loading:** the app fetches `courses.json?t=<now>` with `cache: 'no-store'` at start when its copy is over 6 hours old, when Find a course opens and the copy is over an hour old, and on **⋯ → Reload course list**. The copy lives in `localStorage` `clsGolf.v1.courseList` for offline use. The service worker skips this file. A fetched file with an older `version` than the copy is ignored (the website can serve the old file for a minute after a publish).
- **Near me:** the browser's location (`getCurrentPosition`, 5-minute cache) and the haversine distance to each course's `lat`/`lon` (the clubhouse). Nearest first; Find a course shows 20, then **Show all**. `settings.radius` (5/10/25/50/100 miles, default 10) is only for the online search. Typing in search matches every word against name, city and state (accents ignored).
- **Picking a course** copies one set of tees into the player's own courses with `GolfCourses.toLocal()`: id `cl-<course id>-<tee>` (the same on every device, so sync doesn't duplicate it) and `src: { id, tee }`. When a newer list loads, copies with `src` are refreshed (`useList()` in `golf.js`); rounds keep their own copy of the course, so old scorecards don't change. Saving a course in the course editor drops `src`: an edited copy is the player's own.
- **Tee names:** the standard list is `TEES` in `golf.js` (Black, Blue, Gold, Copper, White, Red, Silver, Bronze, Green). The admin's tee dropdown has **+ Custom tee…**: a new name waits in `clsGolf.v1.admin` `customTees` until the next publish, which writes every non-standard tee name (old `customTees`, new ones and any used by a course) to `courses.json` `customTees`. Every device then offers them (`allTees()`), in the admin editor and in the player's own course editor.
- **Not in the list?** Find a course can also search online (next section).
- **Course ids** never change once published (new ones come from the name, city and state, made unique), so players' copies keep following the right course.

### Online search (OpenGolfAPI)

`courselist.js` `ogl*` functions, shown by `oglPanel()` under the list in Find a course. [OpenGolfAPI](https://opengolfapi.org) is a free public database: no key, works from the browser (CORS `*`), and limits lookups per internet connection per day (500 when checked in December 2026; HTTP 429 after that). One search is 1 lookup (2 when a "name + state" search finds nothing and is retried as typed); opening a course is 2 (`/holes` and `/tees`).

- **Privacy:** requests go out only when the player taps the button. A name search sends the text; near me sends the location rounded to 0.01° (exact distances are computed on the device).
- **License:** the data is ODbL. The credit line (`oglCredit()`) must stay visible wherever its data shows: the results, the check box and the Courses list.
- **Mistakes are common,** so nothing is saved until the player has seen the course form. `oglDraft()` returns the notes shown above it: hole totals more than 10 yards off the listed tee total (over 3% says the holes may be wrong), yards that don't fit the par, missing pars, and what was left blank. A hole list that isn't exactly 9 or 18 is not used. Real example: the Ridge nine at Pole Creek (CO) carried the Meadow nine's holes.
- A course saved this way has `og: <id>` (only for the ADDED badge and the credit line) and no `src`; it is the player's own and doesn't follow anything.

### The course list's Google Sheet

`SITE_SHEET` in `golf.js` is the id of a web app on the site owner's **Golf courses** sheet (same layout and script as a player's own sheet, below). Its courses are added to `courses.json` for everyone. The owner agreed that its courses and this link are public; the rest of their Drive isn't reachable through it. An empty id turns it off.

- **Loading:** `loadSite()` reads the short list (next section) at start (copy over 6 hours old), when Find a course opens (over an hour), and on **Reload course list**. The copy lives in `localStorage` `clsGolf.v1.siteSheet`. Nothing waits for it. A failed read keeps the copy; a first visit tries again after 20 seconds.
- **No doubles:** `listed()` shows each id once. `gs-` ids come from course names, so a player who also connected the same sheet sees each course once, as theirs.
- **Don't copy the sheet's courses into this repo** without asking the owner.
- **Credit:** most locations in the sheet come from OpenGolfAPI (ODbL), so the credit under the list in Find a course must stay.
- **Tests** never call it: the test server blanks `SITE_SHEET`, or swaps in a stand-in.

### Short lists and cards

The script (`sheet-script.js`, version 2) answers three ways: `?list=1` gives the short list, `?cards=["Name", …]` gives the full rows of those courses, and a plain GET gives both tabs whole, as version 1 did. The app always asks for the list. A version 1 script ignores the question and sends everything, and the app then works as it did before, so a sheet can be updated at any time.

- **Why:** with 1,083 courses the whole answer was 1.1 MB, and Google took about 4 seconds to make it, far longer than the download. The saved copy was 955,000 characters, and browsers often stop at about 5 MB for everything.
- **The list** has par, and each tee's name, rating, slope and total yards, so every list and the tee picker work from it. `readShort()` marks its courses `slim: true`: `tees[].yds` instead of `yards`, and no hole handicaps. Use `teeYards(t)` for a total. Never copy a slim course into `db.courses` except through `srStart()`.
- **A card** is read by `wantCards()` when its course is opened, and ahead of time for picked and starred courses. Cards are in `clsGolf.v1.cards`, the newest 300. The list's `stamp` changes when a card does; the old card shows (`old`) until the new one is read.
- **The rest in the background:** Google needs 2 to 4 seconds to answer even for one card (measured January 2027), so `fillCards()` reads every missing card after the list: all at once (`?all=1`, a plain read), or by name when 20 or fewer are missing or changed. They're in IndexedDB (`golf-cards`), not `localStorage`, so the 5 MB limit doesn't apply.
- **No signal:** a card that hasn't been read yet says so, with Try again. Start a round can still tee off with par only (`round.bare`), and `followLists()` fills in the yards and handicaps later.
- **The script keeps the list** in Google's cache for up to 6 hours, because making it is the slow part. New rows and changes typed in the sheet make a new one. A change made to existing rows through an API doesn't, so use **Reload course list** after one (`fresh=1`).
- **Tests** run the real `sheet-script.js` with stand-ins for Google's services.

### A player's own Google Sheet

`courselist.js` `readSheet()`, `fetchSheet()` and `sheetRequest()`; the screens are `sheetBar()` and `sheetSheet()` in `golf.js`.

- **Layout:** the Golf Trip Planner's **Scorecards** tab (`../golf-trip/lists.js`), so keep the two in step. An optional **Courses** tab gives City, State, Latitude and Longitude. Women's par and women's handicap lines are skipped. A card without a full par line or without tees goes to `skipped`, with the reason.
- **Reading it:** the sheet stays private. `sheet-script.js`, deployed as a web app, answers with the list, or the cards asked for (see Short lists and cards).
- **On the device:** `clsGolf.v1.sheet` holds `{ id, title, raw, skipped, fetched }`, where `raw` is the short list as it came (`courses` instead, with an older script). It is not in backups or sync. It is read again when Find a course opens (if over a minute old), at start (over 6 hours), and on **Reload**. A failed read keeps the last copy.
- **Ids** start with `gs-` and come from the course and card names, so picked courses (`src`) follow the sheet on every device. Renaming a course in the sheet makes it a new course.
- **Never publish a player's sheet** or copy its courses into `courses.json`.

### Course scorecards (Scorecard tab)

`ccSection()` and the other `cc…` functions in `golf.js`. They show every course in `listed()` plus courses added by hand, alone before the first round and under the round after that. Under 900 px the list and the card take turns. **Start a round** copies the course into `db.courses` like Find a course does, then opens Start a round with the course and tees picked. The picks live in `cc` until the page reloads. The blank card is its own screen (`cc.mode === 'print'`), so the browser's own Print command prints it too.

### Course layouts

The **Layout** button on the Scorecard tab and the hole strip on the Play screen: `lay…` functions and `playMap…` in `golf.js`, drawn by `layouts.js`.

- **Files:** `layouts/<course id>.json`, the id being the one `readSheet()` makes from the course's name in the site owner's sheet. Renaming a course there loses its map until the file is renamed. `index.json` lists the ids: 1 when the holes are numbered, 0 for shapes only. The format is at the top of `layouts.js`. Coordinates are whole yards from one point, so files are 10 to 76 KB, about a third of that compressed.
- **Loading:** `index.json` when the Scorecard tab or a hole is first drawn, a map the first time its course is opened. The service worker keeps maps in their own cache (`golf-stats-maps`), so an app update doesn't drop them.
- **Colorado, Nevada, Arizona and the Palm Springs area** (the California courses from 33.5 to 34.1 north and east of 116.7 west). The owner agreed to have these courses' files here (January 2027). That doesn't cover other states or the rest of California: ask first.
- **Shapes** are OpenStreetMap data, read from Overture Maps' public files. The credit line (`layCredit()`) must stay wherever a map shows.
- **Hole numbers:** `n: 'map'` means the map's own numbers on the greens or tees. `n: 'card'` means they were worked out: the numbering whose tee-to-green distances best fit every tee's yards on the scorecard, with short walks from green to tee. It is only used when no other numbering comes close, every line follows its fairway and no fairway is left over. Tried on courses whose numbers are known, the five at or near those limits had every green right; courses further outside had mistakes. Some more miss one limit, mostly because the map lacks a fairway or a tee. They were checked by eye, and their card fits the shapes better than other courses' cards do (Kissing Camels' North nine is the exception: its three nines, numbered separately, share no green). At Broken Tee the method, tried without the map's own numbers, got 17 of 18 greens right. The rest show shapes only.
- **Left out:** courses with few greens or fairways on the map, and courses whose club is mapped for its other course only. `p: 1` marks a map with holes missing.
- **Tee spots** are where the distance along the hole fits the card, inside a tee on the map that lies along that hole, not on a neighbor's. A hole without such a spot for a set of tees uses the line from the back tee and says so.

### The list itself

`courseList()` in `golf.js` draws the list in Find a course and in Start a round. The Scorecard tab has its own four views, see below.

- **States** come from the courses, so a new state gets a button by itself. The one picked for A to Z is kept in `settings.courseState`. Near me and a search start from every state (`pick`), so a saved state never hides a match.
- **Stars** are `settings.favs`, keys made from the name, city and state. Like the other settings they stay on the device: not in backups or sync. Recently played comes from the last rounds.
- **27-hole clubs:** courses named `<club> (27 holes): <nine> + <nine>` in the same city become one row (`clubs()`, `nineOf()`). With the number of holes in the name, the part after it can be anything (`A / B`, or one nine), and the nines are picked after opening it. The courses themselves don't change. Counts on screen are rows, not cards.

### The Scorecard tab's four views

`ccList()` draws List, Areas, Map or Table, picked with radio buttons (`ccViews()`) and kept in `settings.courseView` on the device (Areas at first). `ccRows()` works out what matches for all four, so the search, state, order, area and open course carry over.

- **Areas:** `GolfCourses.areas()` groups a state's courses from their coordinates: the town with the most courses takes everything within 30 miles, then the next one; fewer than 3 go to "Everywhere else". New courses need no setup. `AREA_NAMES` gives some areas a better known name than their busiest town, so add to it when a new state brings an odd one.
- **Resorts:** in Areas and Map, courses named `<resort> – <course>` share a row (`resorts()`).
- **Map:** SVG from `states.js` and the area points, with no map service and no signal needed. `mapState()` moves close circles apart and leaves out a name that has no room. Alaska and Hawaii aren't on the map of all states; pick them from the menu.
- **Table:** numbers come from the longest tees. Under 900 px it shows only yards, rating and slope.
- **The card follows the state** (`ccState()`, `ccCourse()`): a new state opens its first course, unless the open course is in it.

### Start a round

`newRound()` and the `sr…` functions in `golf.js`. One sheet with two panes, the course (`.srl`) and the tees (`.srr`): under 900 px `data-step` shows one at a time, and Back goes from the tees to the courses.

- **Courses** come from `srCourses()`: the list, plus courses only in `db.courses`, with their tees together. Picking one saves nothing; `srStart()` copies it into `db.courses` at Tee off.
- **Big buttons** (`srBigs()`): courses within `AT_COURSE` (1 mile) of you, or your last course, then the ones you play most. It waits up to 4 seconds for the location.
- **Tees:** the ones from your last round there (`srPlayed()`), or the closest to `usualYards()`, the middle of your last ten rounds scaled to 18 holes.
- **Play again** (`againRound()`) repeats the last round's course, tees and nine, without its players.

### Two nines as one round

Picking **+ another nine** in Start a round makes a round with `courseId: "<first>+<second>"` and a course copy from `GolfCourses.joinNines()`: rating is the sum and slope the average (null unless both nines have them), hole handicaps are re-ranked to odd and even. Use `courseIdsOf(r)`, `playedOn(r, id)` and `holeCourse(r, h)` instead of `course(r.courseId)`.

### Admin editor and publish

Same idea as the old Mahjong card editor. **⋯ → Settings → Keep the shared course list** saves a fine-grained token (repository `apexfoundryworks/site`, **Contents: Read and write**) in `localStorage` `clsGolf.v1.admin`, together with the unpublished changes (`changes: { id: course | null }`, `null` = delete; new courses use a temporary `new-…` id) and the last copy read from the API (`base`). The token is checked with one read, and is only ever sent to `api.github.com`.

- The **Course list** view (`#admin`, a top tab on iPad and Mac when a token is saved; ⋯ menu on any device) reads the file through the GitHub contents API, so it sees a publish at once instead of after the Pages rebuild. Two columns at 1000 px and up (list, editor); one screen at a time below that.
- **Par on the hole screen:** for a local course with `src` (picked from the list), **Edit par** is replaced by a 🔒 note. Players get **Fix this round**, which writes only `round.holes[i]` and never the course, so `useList()` can keep refreshing the copy. Admins get **Edit in course list** (`editInList()`), which opens `admOpen(src.id)` on the matching tee and focuses that hole's par. Courses without `src` keep the old behavior (round and course both updated).
- Every edit goes straight into `changes` (no Save button); a course edited back to the published version drops out of `changes`. `GolfCourses.check()` gives ✓/! lines; errors (`k: 'err'`) block publishing.
- **Publish** (`GolfCourses.publish()`): GET `contents/golf/courses.json` (sha + content; over 1 MB falls back to `git/blobs`), apply `changes` on top of that latest copy, PUT the old text to `golf/backups/courses-<UTC stamp>.json`, PUT the new file with the sha (`version` = publish time), then delete backups past the newest 20. A 409/422 (someone published in between) re-reads and tries once more, so changes are merged rather than overwritten. Commit message: `Golf course list: <note>`. Errors are turned into plain messages (401 token expired, 403 no write access, 404 repo not visible).
- After a publish the admin's own app uses the new list right away (`useList()`), and players get it within about a minute (Pages rebuild) on their next check or Reload.

## Playing partners, skins and Nassau

All computed from `players`, `h.ps` and `games`, never stored, so editing a hole re-scores everything. Only holes marked `done` count. Scores are gross unless `games.strokes` is on.

- `gameStrokes(r)`: null when off; `{ why }` when a handicap (`r.hcp`, `players[].hcp`, strokes over 18) or a hole handicap is missing, and the games stay gross; otherwise `{ give[], holes[player][hole] }`, off the lowest handicap (half the difference on 9 holes), placed by `allot()`. `gameScore(r)` returns the net or gross score that skins, Nassau and the leaderboard use.

- `skins(r)`: per hole, a unique low score wins `carry` skins (carry starts at 1, +1 on each tie). Returns `{ won[], log[{ n, p, v }], carry }` (player 0 is you).
- `nassau(r)`: front 9, back 9 and overall for 18 holes, one `Match` for 9. Unique low total wins; a tie pushes; `over` is false until every hole of that segment is done (the card then says who leads).
- `settle(r)`: each skin and each finished Nassau bet pays the winner `amount` from every other player, so the net always sums to zero.


## Sync between devices

Optional, off by default (⋯ → Sync between devices). One **secret gist** in the user's own GitHub account holds `{ courses, rounds, deleted, saved }`, sealed with **AES-GCM** under a random 256-bit sync key that never leaves the user's devices (deflate-raw compressed first). The token, key and sync bookkeeping live in `localStorage` `clsGolf.sync`; `clsGolf.sync.copy` caches the last gist text.

- `golf.js` loads the engine with `import('./gistsync.js')` after start-up (browsers won't load modules on `file://`, so there sync just isn't offered) and calls `createGistSync()` with two collections: courses (`c`) and rounds (`r`), timed by `updated`.
- **Merge** is item by item and three-way (hash of each item at the last sync), so rounds from different devices all survive and a deletion on one device deletes everywhere; the timestamp only breaks a tie when both devices changed the same item (newer wins; there is no "both kept" copy for rounds, so stats never count a round twice). Deletions are remembered for 180 days.
- **Stays per device:** sample courses and rounds (`clean()` drops them, `syncApply()` puts them back), `active`, `lastBackup`, a half-measured GPS shot (`gpsFrom`), and all Settings.
- **When it runs:** on open, 6 s after the last `save()`, right away when the app is hidden (iOS may close it), when back online, every 2 min while visible, and on **Sync now**.
- **Adding a device:** **Copy setup link** makes `…/golf/#sync=<base64url {t: token, k: key}>`. Opening it offers to join; pasting it into **Setup link** does the same (the iPhone/iPad Home Screen app has its own storage and can't open links). The hash is removed from the address bar at once.
- A token GitHub refuses, a wrong key or a missing gist shows "⚠︎ Needs attention" on the menu row and a message in the Sync sheet; rate limits and offline just retry.

## ⋯ menu

`menu()` builds grouped rows (`.mgrp` / `.mrow`, icons from `MI` as inline SVG): This round (shown when a round is viewed or active; sets `viewRound` so Share and Players act on it), Your app (Settings, Sync, How to use), Backup, then load/remove samples. The backup reminder shows when there are non-sample rounds, sync is off, and `lastBackup` is empty or older than 30 days. Every row keeps its old `data-act`.

## Course quick fill

`LAYOUTS` holds common par sets (72, 71, 70, par-3, 9-hole 36). `parseScorecard(text)` reads pasted text line by line: the label (letters left after removing numbers) decides the row: `par` keeps values 3-6, `hcp|handicap|hdcp|si|stroke|index` keeps 1-18, `yards|yds|<tee color>|tee` keeps 50-700, so Out/In/Tot totals drop out by range. An unlabeled row of 9+ values in 3-6 counts as par. `Rating nn.n` and `Slope nnn` are matched anywhere. Results fill `draft` and redraw the form; nothing saves until **Save course**.

## Clubs and GPS distances

Per hole: `tee` (club off the tee; on par 3s also the club into the green), `appr` (club into the green on par 4/5) and `shots: [{ club, yds, from, to, t }]`. `settings.bag` picks which `CLUBS` show (default `DEFAULT_BAG` until the golfer sets it up).

- **My bag** (`bagSheet()`, opened from ⋯ → Settings or the "My bag ›" link under each picker): the full list in `CLUB_GROUPS` (woods Driver–9W, hybrids 2H–7H, irons 1i–9i, PW/GW/AW/SW/LW, and wedges by loft 46°–64° and 69°), shown as toggle chips with a live count that turns red over 14. At least one club must stay in. Toggling saves `settings.bag`, redraws the sheet at the same scroll position and redraws the hole screen behind it. The old generic `Hybrid` stays in `CLUBS` so older rounds still count in the Clubs card, and only shows in the sheet if it's in the bag.
- **Pickers** (`clubChips()`): only bag clubs (plus the club already saved on that hole, if it's no longer in the bag). The picked club, or before you pick a suggested one (`suggestClub()`: Driver off a par 4/5 tee; on par 3s and approaches the bag club whose measured average is closest to the yards left, else 7i), is marked `data-mid` and scrolled to the middle of the row by `centerClubs()` after each render. Because a tap redraws the hole screen, the row's old `scrollLeft` is restored first and then smooth-scrolled (instant with reduced motion), so the chip glides to the middle; a new hole snaps straight there. Spacer pseudo-elements at both ends (`calc(50% - 36px)`) let even the first and last club sit in the middle, and the edges fade to show the row scrolls.

- GPS: `navigator.geolocation.watchPosition` (high accuracy) runs only while the hole screen shows an active round, and stops on other screens and when the page is hidden. Fixes with accuracy > 12 m are ignored; `gpsFix()` averages recent fixes within 6 m of the latest one.
- **Mark ball**: the first tap stores `r.gpsFrom`; the next computes `yardsBetween()` (haversine, metres × 1.0936) and pushes a shot (club = `tee` for the first shot on a hole, then `appr`), then chains `gpsFrom` to the ball. Changing hole or finishing clears it. Shots under 5 or over 450 yds are refused as GPS errors.
- `clubStats(holes)` / `clubsCard()` compute per club: count, average, longest, middle range (4+ shots), fairway % and miss side for tee clubs, GIR % for approach clubs. Computed on render, never stored.

## Email round

`emailSheet(r)` in `golf.js`, with the page from `roundpdf.js`. `GolfPdf.page(d)` lays out one US Letter page as a list of shapes; `pdf()` writes them as a PDF and `draw()` puts the same shapes on the preview canvas, so the two can't drift apart. Text uses the PDF's built-in Helvetica (no font file), which only has Western letters: others lose their accent or become `?`.

- **Sending:** a web page can't attach a file to an email (`mailto:` has no attachments), so **Email…** calls `navigator.share({ files, title, text })` and the player picks Mail. iOS Mail uses the title as the subject. The file is made when the sheet opens or the choice changes, because the call has to come straight from the tap.
- **No file sharing (Firefox):** the button is **Open email**, a `mailto:` draft with the text, and the player attaches the saved PDF.

## Share image

`shareCanvas(r)` draws a 1080×1350 PNG on a `<canvas>` (no library). The sheet pre-builds a `File` from `toBlob` when it opens, so the **Share…** tap can call `navigator.share({ files })` immediately (iOS needs the call inside the tap). Without Web Share it falls back to a download link.

## Strokes gained (estimate)

`strokesGained(holes, 'scratch' | 'bogey')` returns `{ total, tee, approach, short, putting }` per 18 holes from the entered stats only (no shot distances):
- total = (par + over × holes) − strokes, with `over` 0 (scratch) or 1 (bogey);
- putting = (GIR × ppg + missed × pngir) − putts, from `SG_BASE`;
- tee = `SG_FW` (0.8) × (fairways hit − baseline rate × fairways) + (baseline penalties − penalties);
- approach = `SG_GIR` (1.0) × (GIR − baseline rate × holes);
- short = total − the other three (residual, so the parts always sum to the total).

Baselines (`SG_BASE`) are rough tour-data-style averages: scratch 60% FW, 67% GIR, 1.80 putts per GIR, 1.50 per missed green, 0.3 penalties; bogey 45%, 22%, 2.05, 1.80, 1.2. The chosen baseline is `settings.sgBase`.

## Handicap estimate

World Handicap System formula: differential = (adjusted score − course rating) × 113 ÷ slope, for finished rounds with rating and slope. Index = average of the lowest differentials from the last 20 (WHS table: 3 rounds → lowest 1 − 2.0, 4 → lowest 1 − 1.0, 5 → lowest 1, 6 → lowest 2 − 1.0, … 20 → lowest 8), rounded to one decimal.

`handicapRun()` replays the rated rounds in date order, because each round's hole cap depends on the index at that time:

- **Hole cap** (`adjustedScore()`): net double bogey, par + 2 + strokes received (`courseHandicap()` spread by `allot()`); par + 5 while there is no index. Without hole handicaps every hole gets the rounded-up share.
- **9-hole rounds:** the nine's differential + `expectedNine(index)`, rounded. The USGA doesn't publish its expected-score table; `0.52 × index + 1.2` is a common approximation that matches its published examples. While there is no index, two nines are added together as one score (a lone one waits, and its `differential()` is null). One nine of an 18-hole course uses half the 18-hole rating and the same slope.
- **Sample rounds** are used only while there is no finished round of your own (`handicapIndex().sample`).

Not applied: the soft and hard caps, exceptional score reductions and playing conditions, so it is labeled an estimate.

## Charts

Hand-written inline SVG (no chart library): single-series bar charts from a zero baseline, and a two-series line chart (fairways `#2f7a50`, greens `#c77d14` dashed, checked for color-blind separation) with a legend and end labels. Every bar or point has a hover/tap tooltip. Charts use a narrower viewBox on phones so labels stay readable.

## Tests

```
cd golf/tests && npm install && npx playwright install chromium
node smoke.mjs                 # BROWSER=webkit for Safari's engine; ONLY=iPhone for one size
```

Covers the golf math (GIR, scrambling, sand saves, putts per GIR, WHS differential and index), adding a course, playing 18 holes, putt limits, par-3 fairways, editing from the scorecard, the three scorecard styles and the open-round card, My bag and the centered club picker, sample rounds and stats, export/import, print layout and no sideways scrolling. The shared course list part checks the scorecard paste with a row per tee, map links and miles, then (at 320 px and Mac sizes, with a made-up list and a stand-in for GitHub's contents API) Find a course with Near me, search and tees, Reload updating added courses, the Near me distance setting, and the admin editor: token check, new course from a paste and a map link, edit, delete, review, publish with a backup, and a publish that hits a conflict and retries. CI: `.github/workflows/golf-tests.yml` (Chromium and WebKit).
