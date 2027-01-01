// The machines' noises. The engine makes them, so the page needs no sound files.
import { ask, prefs } from './store.js'

let context
const sounds = {}
export const isOn = () => prefs.get('sound', true)

// A browser lets a page make noise only after someone clicks or types.
const wake = () => {
  if (context) { if (context.state === 'suspended') context.resume().catch(() => {}); return }
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
  if (!Context) return
  context = new Context()
  for (const name of ['punch', 'space', 'feed', 'line']) {
    ask({ ask: 'sound', name }).then(({ file }) => context.decodeAudioData(file.buffer)).then(sound => { sounds[name] = sound }).catch(() => {})
  }
}
for (const event of ['pointerdown', 'keydown']) addEventListener(event, wake, { capture: true })

export function play(name) {
  if (!isOn() || !sounds[name] || context.state !== 'running') return
  const source = context.createBufferSource(), volume = context.createGain()
  source.buffer = sounds[name]
  volume.gain.value = name === 'line' ? .35 : .8
  source.connect(volume).connect(context.destination)
  source.start()
}
