// The Secret message screen.
import { html, Button, Header, Drawing, useNarrow, useState, useEffect } from './ui.js'
import * as store from './store.js'
import { ask, prefs } from './store.js'
import { cardOf, blank, clean } from './cards.js'
import { paint, picture, cardPages } from './draw.js'
import { save } from './files.js'
import { savePictures } from './pictures.js'

const limit = 800

export function Secret() {
  const message = prefs.get('secretMessage', 'MEET ME AT THE LAKE SATURDAY AT NOON. BRING THE GOOD SANDWICHES.'), showsText = prefs.get('secretShowsText', false)
  const [cards, setCards] = useState([blank()]), [page, setPage] = useState(0), shown = Math.min(page, cards.length - 1), many = cards.length > 1
  useEffect(() => { let isOld; ask({ ask: 'secret', text: message }).then(a => { if (!isOld) { setCards(a.cards.map(cardOf)); setPage(a.cards.length - 1) } }, () => {}); return () => { isOld = true } }, [message]) // The page follows the typing.
  const savePicture = () => many ? savePictures(cards, 'Secret message', showsText) : store.attempt(async () => save('Punch card.png', await picture(cards[0], showsText), 'image/png'))
  return html`<${Header} title="Secret message" detail=${many ? `${message.length} of ${limit} characters, on ${cards.length} cards` : `${message.length} of 80 columns used`}>
      <${Button} title="Prints at the size of a real card" onClick=${() => store.attempt(() => save('Secret message.pdf', cardPages(cards, showsText), 'application/pdf'))}>${useNarrow() ? 'PDF' : 'PDF to print'}<//>
      <${Button} main onClick=${savePicture}>${many ? 'Save pictures' : 'Save picture'}<//><//>
    <main class="secret"><${Drawing} class="face" role="img" aria-label=${showsText ? `Punch card: ${message}` : 'Punch card'} draw=${c => paint(c, cards[shown], { showsText })} of=${[cards, shown, showsText]} />
      ${many && html`<div class="row middle"><${Button} icon="left" label="Card before" disabled=${!shown} onClick=${() => setPage(shown - 1)} /><b>Card ${shown + 1} of ${cards.length}</b><${Button} icon="right" label="Next card" disabled=${shown === cards.length - 1} onClick=${() => setPage(shown + 1)} /></div>`}
      <div class="words"><label><b>Your message</b><textarea class="field mono" rows="3" spellcheck=${false} autocapitalize="characters" value=${message} onInput=${e => { const made = clean(e.target.value, limit); if (made !== e.target.value) { const end = e.target.value.length - e.target.selectionEnd; e.target.value = made; e.target.selectionStart = e.target.selectionEnd = Math.max(0, made.length - end) } prefs.set('secretMessage', made) }}></textarea></label>
        <div><b>On the card</b><label class="pick"><input type="checkbox" checked=${showsText} onChange=${e => prefs.set('secretShowsText', e.target.checked)} /> Print the words along the top</label>
          <p>Leave this off and your friend has to scan the card to read it. Read cards can open what you send. A message longer than 80 characters goes on more cards, up to ${limit} characters.</p></div></div>
    </main>`
}
