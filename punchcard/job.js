// Runs the deck on the table and feeds the printout a few lines at a time.
import { state, deck, newWorker, onDeckChange, refresh, set } from './store.js'
import { say, trayOf } from './cards.js'
import { play } from './sound.js'

const fresh = () => ({
  /// idle, running, printing, stepping, finished, cancelled or checked
  state: 'idle', lines: [], printed: 0,
  /// What is wrong with each bad card, by its place in the deck.
  badCards: {},
  /// The card about to run, the variables, and the names whose values the last statement changed.
  current: null, variables: [], changed: new Set(), isPlaying: false,
  /// True while the program waits for someone to type its data.
  isAsking: false,
  /// The order before the deck was dropped.
  beforeDrop: null,
})
export const job = { ...fresh(), number: 0 }

let module, worker, spare, isWaiting = false, player, printer
export function prepare(compiled) { module = compiled; spare = newWorker(module) }

export const isBusy = () => ['running', 'printing', 'stepping'].includes(job.state)
export function status() {
  const bad = Object.keys(job.badCards).length
  if (job.isAsking) return 'Waiting for your answer'
  return {
    idle: 'Waiting to run', running: 'Running', printing: 'Printing', finished: 'Job finished', cancelled: 'Job cancelled',
    stepping: job.current == null ? 'Starting' : `Card ${job.current + 1} runs next`, checked: bad ? `${bad} ${bad === 1 ? 'error' : 'errors'} found` : 'No errors found',
  }[job.state]
}

function quiet() {
  worker?.terminate()
  worker = null
  clearInterval(player)
  clearInterval(printer)
  isWaiting = false
}
export function clear() { quiet(); Object.assign(job, fresh()); refresh() }
onDeckChange(clear)

export function start(action) {
  if (isBusy()) return
  const { beforeDrop } = job, d = deck()
  clear()
  Object.assign(job, { beforeDrop, number: job.number + 1, state: action === 'step' ? 'stepping' : 'running', isChecking: action === 'check' })
  worker = spare
  spare = newWorker(module)
  worker.onmessage = ({ data }) => receive(data)
  worker.onerror = error => { error.preventDefault(); receive({ kind: 'failed', reason: 'THE BROWSER RAN OUT OF ROOM' }) }
  worker.postMessage({ order: { action, language: d.language, title: d.name, jobNumber: job.number, cards: d.cards.map(c => say(c).padded), tray: trayOf(d)?.text } })
  set({ tool: 'run' })
}

const answer = answer => { isWaiting = false; worker?.postMessage({ answer }) }

function receive(message) {
  const before = job.lines.length
  if (message.lines) job.lines = [...job.lines.slice(0, message.from), ...message.lines]
  if (message.variables) {
    const old = new Map(job.variables.map(v => [v.name, v.value]))
    job.changed = new Set(message.variables.filter(v => old.get(v.name) !== v.value).map(v => v.name))
    job.variables = message.variables
  }
  switch (message.kind) {
    case 'pause':
      job.current = message.card
      job.printed = job.lines.length
      isWaiting = true
      if (job.lines.length > before) play('line')
      break
    case 'input':
      job.printed = job.lines.length
      job.isAsking = true
      play('line')
      break
    case 'failed': end([{ text: `*** ${message.reason}`, error: true }, { text: 'JOB CANCELLED', error: true }], 'cancelled'); break
    case 'done':
      job.badCards = Object.fromEntries(message.badCards.map(b => [b.card, b.message]))
      finish(job.isChecking ? 'checked' : message.succeeded ? 'finished' : 'cancelled')
  }
  refresh()
}

/// Ends a job from outside the program.
function end(lines, how) {
  job.lines = [...job.lines, ...lines]
  job.printed = job.lines.length
  finish(how)
}

function finish(how) {
  const wasStepping = job.current != null || job.state === 'stepping'
  quiet()
  Object.assign(job, { isPlaying: false, isAsking: false, current: null })
  if (wasStepping || job.printed === job.lines.length) { job.printed = job.lines.length; job.state = how; return }
  job.state = 'printing'
  const step = Math.max(1, Math.floor(job.lines.length / 100)), bad = job.badCards
  job.badCards = {}
  printer = setInterval(() => {
    job.printed = Math.min(job.lines.length, job.printed + step)
    play('line')
    if (job.printed === job.lines.length) { clearInterval(printer); Object.assign(job, { state: how, badCards: bad, how: null }) }
    refresh()
  }, 45)
  Object.assign(job, { how, bad })
}

export function stop() {
  if (job.state === 'printing') { clearInterval(printer); Object.assign(job, { printed: job.lines.length, state: job.how, badCards: job.bad }) }
  else if (isBusy()) end([{ text: '' }, { text: '*** STOPPED BY THE OPERATOR', error: true }, { text: 'JOB CANCELLED', error: true }], 'cancelled')
  refresh()
}

// MARK: Stepping

/// Runs the next statement, starting the job if it is not being stepped through.
export function step() {
  if (job.state !== 'stepping') return start('step')
  if (isWaiting) answer({})
}
export function togglePlay() {
  job.isPlaying = !job.isPlaying
  clearInterval(player)
  if (job.isPlaying) { step(); player = setInterval(step, 450) }
  refresh()
}
/// Stops stepping and lets the job finish at full speed.
export function runToEnd() {
  if (!isWaiting) return
  clearInterval(player)
  Object.assign(job, { isPlaying: false, current: null, state: 'running' })
  answer({ runOn: true })
  refresh()
}

// MARK: Typing data

/// Gives the program the line it waits for. With no text the data has ended.
export function reply(text) {
  if (!job.isAsking) return
  job.isAsking = false
  answer(text == null ? {} : { text })
  refresh()
}
