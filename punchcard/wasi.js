// The little of WASI that the engine needs: a clock, random numbers and somewhere to print.
// There are no files. Anything else answers "not supported".

export class Exit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code }
}

/// `memory` returns the engine's memory, which moves when it grows. `write` gets what the engine
/// prints, `time` is in milliseconds and `random` is one byte.
export function wasi(memory, { write = () => {}, time = Date.now, random = () => Math.random() * 256 } = {}) {
  const BADF = 8, NOSYS = 52
  const view = () => new DataView(memory())
  const bytes = (at, count) => new Uint8Array(memory(), at, count)
  const known = {
    args_sizes_get(count, size) { view().setUint32(count, 1, true); view().setUint32(size, 2, true); return 0 },
    args_get(list, text) { view().setUint32(list, text, true); bytes(text, 2).set([112, 0]); return 0 },
    environ_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0 },
    environ_get: () => 0,
    clock_time_get(id, precision, at) {
      view().setBigUint64(at, BigInt(Math.round(time())) * 1000000n, true)
      return 0
    },
    clock_res_get(id, at) { view().setBigUint64(at, 1000000n, true); return 0 },
    random_get(at, count) {
      const room = bytes(at, count)
      for (let i = 0; i < count; i++) room[i] = random()
      return 0
    },
    fd_write(fd, parts, count, written) {
      if (fd !== 1 && fd !== 2) return BADF
      let total = 0
      for (let i = 0; i < count; i++) {
        const at = view().getUint32(parts + i * 8, true), size = view().getUint32(parts + i * 8 + 4, true)
        write(bytes(at, size).slice())
        total += size
      }
      view().setUint32(written, total, true)
      return 0
    },
    fd_fdstat_get(fd, at) {
      if (fd > 2) return BADF
      bytes(at, 24).fill(0)
      view().setUint8(at, 2) // a terminal
      view().setBigUint64(at + 8, 0xffffffffffffffffn, true)
      return 0
    },
    fd_read(fd, parts, count, read) { view().setUint32(read, 0, true); return fd === 0 ? 0 : BADF },
    fd_prestat_get: () => BADF,
    fd_close: () => 0,
    sched_yield: () => 0,
    proc_exit(code) { throw new Exit(code) },
  }
  return new Proxy(known, { get: (all, name) => all[name] ?? (() => NOSYS) })
}
