// What only this site needs around Punch Card. The app's own files don't know about it.

// The Add to Home Screen button goes at the bottom of the list of decks, once the list is there.
const spot = document.getElementById('install-spot'), app = document.getElementById('app')
function place() {
  const list = app.querySelector('.sidebar')
  if (!list) return false
  list.append(spot)
  spot.hidden = false
  // The engine has loaded by now, so the offline copy can take it from the browser instead of downloading it again.
  navigator.serviceWorker?.register('sw.js').catch(() => {})
  return true
}
if (!place()) new MutationObserver((_, watcher) => { if (place()) watcher.disconnect() }).observe(app, { childList: true })

// While that button's guide is open, keys belong to the guide. Esc would also throw away the card in the keypunch.
let hasGuide = false
addEventListener('keydown', () => { hasGuide = !!document.querySelector('.a2hs-back') }, { capture: true })
document.addEventListener('keydown', event => { if (hasGuide) event.stopPropagation() })
