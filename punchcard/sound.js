// The machines' noises. The engine makes them, so the page needs no sound files.
import { ask, prefs } from './store.js'

let context, silence, missed, tries = 0, isAsked = false
const sounds = {}
export const isOn = () => prefs.get('sound', true)
/// Call it from the click that changes it, because a browser may start sound only then.
export function turn(on) { prefs.set('sound', on); ignoreSilentSwitch(); wake() }

// A browser lets a page make noise only after someone clicks or types. iPhones and iPads have two more
// rules. A finger counts when it lifts, not when it lands. And the silent switch mutes a page's sounds,
// unless the page says that it plays media.
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

function ignoreSilentSwitch() {
  if (!isApple) return
  if (navigator.audioSession) { try { navigator.audioSession.type = isOn() ? 'playback' : 'auto' } catch { /* the recording may still do it */ } }
  // Some iPhones ignore that setting, but go by a recording being played. This one is a second of silence.
  if (!silence) {
    const bytes = new Uint8Array(44 + 8000).fill(128), v = new DataView(bytes.buffer), word = (at, t) => bytes.set([...t].map(c => c.charCodeAt(0)), at)
    word(0, 'RIFF'); v.setUint32(4, 8036, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); word(36, 'data'); v.setUint32(40, 8000, true)
    silence = new Audio('data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes)))
    silence.loop = true
  }
  if (!isOn() || document.hidden) silence.pause(); else if (silence.paused) silence.play().catch(() => {})
}

/// Starts the sound. Safe to call at every key, click and lifted finger.
function wake() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
  if (!isOn() || !Context) return
  if (!silence || silence.paused) ignoreSilentSwitch()
  if (context?.state === 'running') return
  try {
    // One that will not start after a few taps is stuck, which can happen after a phone call. Begin again.
    if (context && ++tries > 6) { context.close().catch(() => {}); context = null }
    if (!context) {
      tries = 0
      const mine = context = new Context()
      mine.onstatechange = () => { if (mine === context) started() }
    }
    context.resume().then(started).catch(() => {})
  } catch { return /* no sound device: the machines stay quiet */ }
  if (isAsked) return
  isAsked = true
  for (const name of ['punch', 'space', 'feed', 'line']) {
    ask({ ask: 'sound', name }).then(({ file }) => context.decodeAudioData(file.buffer)).then(sound => { sounds[name] = sound; started() }).catch(() => {})
  }
}
// The very first key lands before the sound is ready, so it is heard a moment late instead of not at all.
function started() {
  if (context?.state !== 'running') return
  tries = 0
  if (!missed || !sounds[missed.name]) return
  const { name, at } = missed
  missed = null
  if (performance.now() - at < 600) play(name)
}
addEventListener('pointerdown', event => { if (event.pointerType !== 'touch') wake() }, { capture: true })
for (const event of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(event, wake, { capture: true })
addEventListener('visibilitychange', () => { if (silence) ignoreSilentSwitch() })

export function play(name) {
  if (!isOn()) return
  if (!sounds[name] || context?.state !== 'running') { missed = { name, at: performance.now() }; return }
  const source = context.createBufferSource(), volume = context.createGain()
  source.buffer = sounds[name]
  volume.gain.value = name === 'line' ? .35 : .8
  source.connect(volume).connect(context.destination)
  source.start()
}
