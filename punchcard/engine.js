// Talks to the engine, punchcard.wasm. A `Job` runs a deck and a `Desk` answers everything else.
//
// A browser cannot hold a program still while someone types. So when a job asks for something new it
// is thrown away, and when the answer comes it runs again from the first card with every answer so
// far. Its clock and random numbers are kept too, so it gets to the same place in the same state.

import { wasi, Exit } from './wasi.js'

/// What `ask` throws to end a job that has to wait.
const waiting = Symbol('waiting')

/// One engine that stays up and answers the page's questions, which are in Web/Engine/Calls.swift.
export class Desk {
  constructor(module) { this.module = module }

  start() {
    const memory = () => this.exports.memory.buffer
    const host = {
      tell() {},
      // The engine asks for a job when it starts. This one has none.
      ask(at, count, answer, limit) { return -1 },
      take: (part, at, limit) => {
        const bytes = this.parts[part]
        if (!bytes) return -1
        if (limit >= bytes.length) new Uint8Array(memory(), at, bytes.length).set(bytes)
        return bytes.length
      },
      give: (part, at, count) => { this.given[part] = new Uint8Array(memory(), at, count).slice() },
    }
    const { exports } = new WebAssembly.Instance(this.module, { host, wasi_snapshot_preview1: wasi(memory) })
    this.exports = exports
    try { exports._start() } catch (error) { if (!(error instanceof Exit)) throw error }
  }

  /// `picture` is red, green and blue bytes. Answers with JSON, and with a `file` when there is one.
  ask(question, picture) {
    this.parts = [new TextEncoder().encode(JSON.stringify(question)), picture]
    this.given = []
    if (!this.exports) this.start()
    // After a crash the next question gets a new engine.
    try { this.exports.call() } catch (error) { this.exports = null; throw error }
    if (!this.given[0]) throw new Error('The engine did not understand that.')
    const answer = JSON.parse(new TextDecoder().decode(this.given[0]))
    if (this.given[1]) answer.file = this.given[1]
    this.parts = this.given = null
    return answer
  }
}

export class Job {
  /// `order` is what the engine should do. `show` gets its messages.
  constructor(module, order, show) {
    Object.assign(this, { module, order, show, answers: [], clock: [], seed: crypto.getRandomValues(new Uint32Array(1))[0] | 1 })
  }

  answer(answer) { this.answers.push(answer); this.run() }

  run() {
    let memory, asked = -1, ticks = 0, seed = this.seed
    const read = (at, count) => new TextDecoder().decode(new Uint8Array(memory.buffer, at, count))
    const reply = (value, at, limit) => {
      const text = new TextEncoder().encode(JSON.stringify(value))
      if (text.length >= limit) return -1
      new Uint8Array(memory.buffer, at, text.length).set(text)
      return text.length
    }
    const host = {
      tell: (at, count) => this.show(JSON.parse(read(at, count))),
      ask: (at, count, answer, limit) => {
        // The first question is what to do.
        if (asked++ < 0) return reply(this.order, answer, limit)
        if (asked <= this.answers.length) return reply(this.answers[asked - 1], answer, limit)
        this.show(JSON.parse(read(at, count)))
        throw waiting
      },
      take: () => -1, give() {},
    }
    const system = wasi(() => memory.buffer, {
      time: () => this.clock[ticks++] ??= Date.now(),
      random: () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed & 255 },
    })
    try {
      const { exports } = new WebAssembly.Instance(this.module, { host, wasi_snapshot_preview1: system })
      memory = exports.memory
      exports._start()
    } catch (error) {
      if (error === waiting || error instanceof Exit) return
      // A browser has less room than the Mac app for programs that call themselves.
      const tooDeep = error instanceof RangeError || /stack|recursion/i.test(error.message)
      this.show({ kind: 'failed', reason: tooDeep ? 'TOO MANY CALLS INSIDE CALLS FOR THIS BROWSER' : `MACHINE CHECK. ${error.message}` })
    }
  }
}
