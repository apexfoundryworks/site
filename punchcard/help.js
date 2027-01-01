// Punch Card Help. The pages say what the Mac app's do (HelpGuide.swift), in the words of the web version.
// The language pages come from the engine.
import { html, Button, Header, useState, useEffect, useRef } from './ui.js'
import { state, set, language } from './store.js'
import { hex } from './draw.js'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const Alt = isMac ? 'Option' : 'Alt', Command = isMac ? 'Command' : 'Control'

// A block is a text, { heading }, { steps }, { bullets }, { list: [name, meaning] }, { code } or { program, in }.
const pages = [
  ['Start here', [
    ['start', 'Your first program', [
      'A program is a deck of cards. Each card holds one line, up to 80 characters. You punch the cards, put them in the hopper and run the job, and the answer comes out on the printer.',
      { heading: 'Run a deck that is ready' }, { steps: ['Choose a sample in the list of decks, such as Hello FORTRAN.', 'Press Run deck. The cards go through the reader and the printout appears.'] },
      { heading: 'Punch your own' }, { steps: ['Press the plus sign beside Decks. The Keypunch opens.', 'Choose BASIC as the card type at the top.', 'Type the first line below and press Return, or Release on a phone. The card goes into the deck.', 'Type the second line and press Return.', 'Press Run deck.'] },
      { program: '10 PRINT "HELLO"\n20 END', in: 'basic' },
      'Your decks are saved in this browser as you go. The other pages here explain each screen, and there is one page for each language.']],
    ['decks', 'Decks', [
      'The list holds your decks, grouped by language. The deck you choose is the one every screen works on. On a phone, the button with three lines opens the list.',
      { list: [['Make a deck', `Press the plus sign, or ${Alt}-N.`], ['Find a deck', `Press the magnifying glass, or ${Alt}-F. Type part of its name or language.`], ['Rename or delete', 'Press the three dots beside the deck. Undo brings a deleted deck back until you close the page. After that, look in Restore decks in the menu.'],
        ['Fold a language away', 'Press its name.'], ['All, Mine and Samples', 'Choose which decks the list shows. A sample you change becomes yours.'], ['Get the samples back', 'Choose Restore sample decks in the menu. A sample you changed stays, with "(mine)" after its name.'],
        ['Change the card type', 'Choose a language on the Keypunch or Run a deck screen. It sets the card color, the Tab stops and the language that runs. It does not translate the program.']] }]],
  ]],
  ['Screens', [
    ['read', 'Read cards', [
      'Reads the holes in photos or scans of punch cards and turns them back into cards. The photos stay on your device.',
      { steps: ['Put one card in each photo, flat on a dark, plain surface, with the whole card in the picture.', 'Drop the photos on the screen, or press Open photos. On a phone it can take the picture too.', 'Check what the card says, then add it to the deck.'] },
      { heading: 'If a card is misread' }, { bullets: ['Drag the four dots onto the card’s corners. Dot 1 goes on the cut corner.', 'Move Hole sensitivity until the columns are right.', 'Press Fix card to correct single columns. It shows the photo with the holes that were found outlined in blue. Press a spot to add or take away a hole, or type over the line.', 'Moving a dot or the sensitivity reads the card again and drops what you fixed by hand, so fix it last.'] },
      { heading: 'A stack of photos' }, 'The list marks the photos that need a look. The Add good cards button puts the rest in the deck, in order. If you fix a photo later and add it, its card goes in its own place among them.']],
    ['keypunch', 'Keypunch', [
      'Just type. Each key punches one column, and Return sends the card to the deck. On a phone, use the keys on the screen.',
      { list: [['Release (Return)', 'Sends the card to the deck and feeds a new one.'], ['Discard (Esc)', 'Throws the card away.'], ['Skip (Tab)', 'Jumps to the next field for this card type.'], ['Dup (Control-D)', 'Copies this column from the card before. Hold the keys to copy more.'],
        ['Multi punch (Control-M)', 'Punches several characters into one column. Press it again to move on.'], ['Shift', 'For the keys on the screen. On your own keyboard, type as usual.']] },
      'There is no backspace, because a hole cannot be filled in. Discard the card and punch it again. A card you have not finished is still there when you come back.',
      { heading: 'Sound' }, 'Turn sound off and Turn sound on are in the menu. While the sound is on, it plays on an iPhone or iPad in Silent Mode too, and may pause your music. No sound? Turn up the volume. If it stays quiet, turn off Silent Mode.',
      { heading: 'Fix a card in the deck' }, 'The easy way is Edit card on the Run a deck screen. To do it the way people had to then:',
      { steps: ['Choose the card on the Run a deck screen, press the three dots, then Punch again.', 'Use Dup to copy each good column, and type over the bad ones.', 'Copy the rest of the card with Dup, then press Return. The new card takes the old one’s place.'] },
      { heading: 'Columns' }, 'Programs use columns 1 to 72. Columns 73 to 80 are for sequence numbers, and the languages ignore them. The help card shows where things go in the deck’s language.']],
    ['run', 'Run a deck', [
      'The cards are in the hopper on the left, and the printout comes out on the right. On a phone, switch between them at the top. The three dots at the top hold the buttons that do not fit.',
      { list: [['Run job', `Runs the program (${Alt}-R). Stop ends it.`], ['Check', `Looks for bad cards without running the program (${Alt}-K). Some mistakes, such as dividing by zero, only show when it runs.`],
        ['Step', `Runs one statement at a time (${Alt}-T). The next card is lit, and the variables that just changed stand out. Play steps by itself, and Run to end finishes at full speed.`], ['Number', 'Punches sequence numbers in columns 73 to 80.'],
        ['Drop and Sort', 'Drop scatters the deck, as if it fell on the floor. Sort puts a numbered deck back in order.'], ['Printout', 'Saves it on green-bar paper as a PDF, which you can print, or as text.']] },
      { heading: 'Work on the cards' },
      { list: [['See a whole line', 'Choose a card. The strip at the top shows all 80 columns. The arrow keys move from card to card.'], ['Change a card', 'Choose it, then Edit card, or double-click it. Type over the line, or press a spot on the card to punch it or fill it in.'], ['See the holes', 'Choose a card, press the three dots, then Show whole card.'],
        ['Move a card', `Drag it by its three bars, or press ${Alt}-Up or ${Alt}-Down Arrow.`], ['Add cards in the middle', 'Choose a card, then Insert before or Insert after.'], ['Choose several cards', `Shift-click or ${Command}-click them, or press Choose several. Then drag, cut, copy, paste or remove them together.`], ['Remove cards', 'Choose them and press Delete or the Remove button.']] },
      { heading: 'What is different from the Mac app' }, 'A program that calls itself can go a few hundred calls deep here, and up to 1,000 on a Mac.']],
    ['tape', 'Paper tape', [
      'Punches 8-channel ASCII tape, and reads it back. Just type to punch. Each character is one row of holes.',
      { list: [['Rub out (Delete)', 'Punches every hole in the last row, which the reader skips.'], ['Read tape', 'Plays the tape back at Teletype speed or high speed. Rewind goes back to the start.'], ['Deck to tape', 'Punches the current deck on a new tape.'], ['Tape to deck', 'Makes a new deck from the tape.'], ['Undo', 'Takes back typing, New tape, Deck to tape and Open.'],
        ['Punch a row by hand', 'Set the eight switches, then press Punch row.'], ['Open and Save', 'Tape files are plain bytes, one for each row, like the .ptap files PDP-11 simulators use.']] },
      'The lights show the address and the row under the reader in groups of three, for reading octal.']],
    ['secret', 'Secret message', [
      'Punches a message on a card to send to a friend. A message longer than 80 characters goes on more cards, up to 800 characters.',
      { bullets: ['Leave the words off, and your friend has to work out the holes or scan the card.', 'Save picture keeps it as a picture you can send. More than one card is saved as a zip file of pictures, in order.', 'PDF to print makes a page for each card. Print it at 100 percent to get cards of the real size.', 'Open the picture or the zip file on Read cards to read the message.'] }]],
    ['print', '3D print', [
      'Makes a card with real holes for a 3D printer.',
      { steps: ['Type a name or a few words, or choose Card from deck and pick a card.', 'Choose a shape and a thickness. The preview color does not change the file.', 'Press Save STL and open the file in your slicer. It is in millimeters.', 'Print it flat, with no supports.'] },
      { list: [['Business card', '20 columns'], ['Bookmark', '36 columns'], ['Coaster', '16 columns'], ['Full-size card', '80 columns, as big as a real card. Check that 187 by 83 mm fits your printer.']] },
      'To start from a card in a deck, choose it on the Run a deck screen, press the three dots, then 3D print card.']],
  ]],
  ['How to', [
    ['data', 'Give a program data', [
      'A program can read numbers and text while it runs. There are three ways to give it some.', { heading: 'Data cards in the deck' }, 'Punch a card that says $DATA after the program, then the data cards. In FORTRAN, leave out $DATA and put the data cards after the last END.',
      { heading: 'Type answers as it runs' }, 'If the deck has no data cards, the program waits while you type a line under the printout and press Return. It also waits if it needs more cards than there are, unless the program checks for the end of its data. No more data tells it the cards have ended.',
      { heading: 'A data tray' }, 'A tray keeps a set of data beside the deck, so one program can run with several sets.', { steps: ['On the Run a deck screen, open the Tray menu under the cards and choose New tray.', 'Type the data, one card on each line.', 'Run the job. The Data menu chooses which tray the program reads.'] },
      'A tray is used instead of the data cards in the deck. Choose Cards in the deck to go back to them.', 'Each language’s page shows how it reads a card. For an example, try the sample called Average of data cards.']],
    ['mistakes', 'Fix mistakes', [{ list: [['Undo', `The bent arrow above the decks, or ${Command}-Z, takes back any change to the decks or the paper tape until you close the page.`], ['Red words under a card', 'They say what is wrong with it. Choose the card, then Edit card.'], ['Decks are gone or wrong', 'Choose Restore decks in the menu.'], ['The program never ends', `Press Stop, or ${Alt}-period. Every job also has a time limit.`],
      ['A wrong answer', 'Use Step to watch the variables change.'], ['The end of a line is ignored', 'It may go past column 72. Choose the card and look at the numbers above it.'], ['The program runs in the wrong language', 'Check the card type above the cards.']] }]],
    ['files', 'Import and export', [{ heading: 'Bring programs in' },
      { list: [['Paste', `Copy a program anywhere, then press ${Command}-V on the Keypunch or Run a deck screen. Each line becomes a card, behind the ones you have chosen or at the end.`], ['Paste a program', 'In the menu. It works on a phone too, and can start a new deck.'], ['Drop files', 'Drop program files on the page. Choose each one’s language, and whether they make new decks or join the current one.'],
        ['Ada in several files', 'Choose or drop the files together, such as main.adb and generic_stack.adb. They go in one new deck, in any order.'], ['Import decks or programs', 'In the menu. Choose one or more text files, or decks saved with Export deck with its data, here or on a Mac.'], ['Add a file to this deck', 'In the menu. It adds the cards to the current deck.']] },
      'If a line or a character does not fit on a card, Punch Card shows you before it goes on. Cards have no lowercase letters, so small letters become capitals. Brackets and braces turn into the stand-ins each language uses.',
      { heading: 'Save things as files' },
      { list: [['Export deck as text', 'Saves the deck as a text file, with the data tray it is using.'], ['Export deck with its data', 'Saves the deck with its name, language, every tray and every hole. The Mac app opens it too.'], ['Export card pictures', 'Saves a zip file with a picture of each card. Open it on Read cards to get the cards back. Pictures do not hold the deck’s name or language.'], ['Save printout as PDF', 'In the menu. The Printout menu on the Run a deck screen can also save it as text.']] }]],
    ['backups', 'Back up your decks', [
      'Your decks are kept in this browser, on this device. They are not in an account, so another browser or device does not have them, and clearing the browser’s data erases them. Safari may also erase them after a week in which you do not visit. Save a file now and then.',
      { heading: 'Keep a copy somewhere safe' }, 'Back up all decks in the menu saves every deck in one file. Restore decks opens it with Choose a file. The file moves your decks to another device, and to and from the Mac app.',
      { heading: 'Go back to an earlier copy' }, 'Punch Card also keeps copies in this browser: one when you open the page, and one every 15 minutes while you make changes. The newest 12 stay, and the last one of each day for a month.',
      { steps: ['Choose Restore decks in the menu.', 'Choose a date.', 'Choose whether to bring back only the decks that are gone, or to put everything from that copy in place of the decks you have now.', 'Press Restore. The decks it replaces are kept as a copy too, and Undo works.'] }, 'Paper tape is not in the backups.']],
    ['shortcuts', 'Keyboard shortcuts', [{ heading: 'Anywhere' },
      { list: [[`${Alt}-1 to 6`, 'Go to a screen'], [`${Alt}-R`, 'Run the job'], [`${Alt}-K`, 'Check the deck'], [`${Alt}-T`, 'Step through the job'], [`${Alt}-period`, 'Stop the job'], [`${Alt}-N`, 'New deck'], [`${Alt}-F`, 'Find a deck'], [`${Command}-Z`, 'Undo'], [`Shift-${Command}-Z`, 'Redo'], [`${Command}-V`, 'Paste a program or cards']] },
      { heading: 'Keypunch' }, { list: [['Return', 'Release the card'], ['Tab', 'Skip to the next field'], ['Esc', 'Discard the card'], ['Control-D', 'Dup, copy a column from the card before'], ['Control-M', 'Multi punch']] },
      { heading: 'Run a deck' }, { list: [['Up and Down Arrow', 'Move from card to card, after you choose one'], ['Return', 'Edit the card'], [`${Alt}-Up or Down Arrow`, 'Move the cards you chose'], ['Shift-click', 'Choose every card up to this one'], [`${Command}-click`, 'Choose one more card'], [`${Command}-A`, 'Choose all the cards'], [`${Command}-X and ${Command}-C`, 'Cut or copy the cards you chose'], ['Delete', 'Remove the cards you chose']] },
      { heading: 'Paper tape' }, { list: [['Return', 'Punch a carriage return and a line feed'], ['Delete', 'Rub out the last row']] }, { heading: 'Read cards' }, { list: [['Arrow keys', 'Move the corner dot you pressed last. Hold Shift to move it further.']] }]],
  ]],
]

const languagePage = ({ id, title, help }) => [`language-${id}`, title, [help.layout, { code: help.rows.map(r => [r.code, r.meaning]) }, { heading: 'A whole program' }, { program: help.example, in: id }, { heading: 'Good to know' }, { bullets: [...help.notes, ...help.more] }, { heading: 'What works' }, { bullets: help.works }, { heading: 'What does not' }, help.missing]]
const words = page => JSON.stringify(page.slice(1)).toLowerCase()

const Block = ({ block: b }) => typeof b === 'string' ? html`<p>${b}</p>` : b.heading ? html`<h2>${b.heading}</h2>` : b.steps ? html`<ol>${b.steps.map(s => html`<li>${s}</li>`)}</ol>` : b.bullets ? html`<ul>${b.bullets.map(s => html`<li>${s}</li>`)}</ul>`
  : b.program ? html`<pre style=${{ background: hex(language(b.in).stock) }}>${b.program}</pre>` : html`<dl class=${b.code ? 'code' : ''}>${(b.list ?? b.code).map(([name, meaning]) => html`<dt>${name}</dt><dd>${meaning}</dd>`)}</dl>`

export function Help({ tools }) {
  const [search, setSearch] = useState(''), page = useRef(), sections = [...pages, ['Languages', state.languages.map(languagePage)]]
  const wanted = search.toLowerCase().split(/\s+/).filter(Boolean), found = sections.map(([title, list]) => [title, list.filter(p => wanted.every(w => words(p).includes(w)))]).filter(([, list]) => list.length), shown = found.flatMap(([, list]) => list)
  const open = shown.find(p => p[0] === state.helpTopic) ?? shown[0] ?? pages[0][1][0], tool = tools.find(([id]) => id === open[0])
  useEffect(() => { page.current.scrollTop = 0 }, [open[0]])
  return html`<${Header} title="Punch Card Help" detail="">${tool && html`<${Button} onClick=${() => set({ tool: tool[0], helpTopic: null })}>Go to this screen<//>`}<${Button} main onClick=${() => set({ helpTopic: null })}>Close<//><//>
    <main class="help"><nav aria-label="Help pages"><input type="search" class="field" aria-label="Search help" placeholder="Search help" value=${search} onInput=${e => setSearch(e.target.value)} />
        <select aria-label="Help page" value=${open[0]} onChange=${e => set({ helpTopic: e.target.value })}>${found.map(([title, list]) => html`<optgroup label=${title}>${list.map(p => html`<option value=${p[0]}>${p[1]}</option>`)}</optgroup>`)}</select>
        <div>${found.map(([title, list]) => html`<h3>${title}</h3>${list.map(p => html`<button type="button" aria-current=${p === open || p[0] === open[0]} onClick=${() => set({ helpTopic: p[0] })}>${p[1]}</button>`)}`)}${!shown.length && html`<p>No page matches</p>`}</div></nav>
      <article ref=${page} tabindex="0"><div><h1>${open[1]}</h1>${open[2].map(block => html`<${Block} block=${block} />`)}</div></article></main>`
}
