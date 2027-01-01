// Saves one picture for each card in a zip file, which Read cards takes back.
import * as store from './store.js'
import { deck, ask, open } from './store.js'
import { picture } from './draw.js'
import { save, zip } from './files.js'

export const savePictures = (cards, name, showsText) => store.attempt(async () => {
  if (!cards.length) throw new Error('This deck has no cards yet.')
  const files = []
  let isStopped = false
  try {
    for (const card of cards) {
      if (files.length % 5 === 0) { open({ kind: 'busy', title: 'Making the pictures', done: files.length, total: cards.length, stop: () => { isStopped = true } }); await new Promise(done => setTimeout(done)) }
      if (isStopped) return
      files.push({ name: `${name.replace(/[/\\:]/g, '-')} ${String(files.length + 1).padStart(4, '0')}.png`, bytes: await picture(card, showsText) })
    }
  } finally { open(null) }
  await save(`${name} cards.zip`, zip(files), 'application/zip')
})

/// The deck as it runs, with the data from its tray.
export const wholeDeck = async () => (await ask({ ask: 'whole', deck: deck() })).cards.map(columns => ({ columns }))
export const saveDeckPictures = () => store.attempt(async () => savePictures(await wholeDeck(), deck().name, true))
