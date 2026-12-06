/// <reference lib="webworker" />
import type { ComputeModule, FromWorker, SimDef, ToWorker } from './protocol'

const mods = import.meta.glob<ComputeModule>('../models/**/*.compute.ts', { eager: true })
const tasks: Record<string, (a: any) => any> = {}
const sims: Record<string, SimDef> = {}
for (const m of Object.values(mods)) {
  Object.assign(tasks, m.tasks ?? {})
  Object.assign(sims, m.sims ?? {})
}

const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m)

type Run = { id: number; def: SimDef; state: any; total: number; paused: boolean; stopped: boolean; chunk: number; lastPost: number; t0: number; startDone: number }
let run: Run | null = null

function loop() {
  const r = run
  if (!r || r.paused || r.stopped) return
  const sliceStart = performance.now()
  // работаем ~25 мс, потом отдаём управление, чтобы принять pause/stop
  while (performance.now() - sliceStart < 25) {
    const left = r.total - r.def.done(r.state)
    if (left <= 0) break
    const n = Math.min(left, r.chunk)
    const t = performance.now()
    r.def.step(r.state, n)
    const dt = performance.now() - t
    if (dt < 4) r.chunk = Math.min(r.chunk * 2, 1 << 20)
    else if (dt > 12) r.chunk = Math.max(1, Math.floor(r.chunk / 2))
  }
  const done = r.def.done(r.state)
  const finished = done >= r.total
  const now = performance.now()
  if (finished || now - r.lastPost > 50) {
    r.lastPost = now
    const rate = ((done - r.startDone) / Math.max(1, now - r.t0)) * 1000
    post({ type: 'sim:progress', id: r.id, snap: r.def.snapshot(r.state), done, total: r.total, finished, rate })
  }
  if (!finished) setTimeout(loop, 0)
  else run = null
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  try {
    switch (msg.type) {
      case 'task': {
        const fn = tasks[msg.name]
        if (!fn) throw new Error('Неизвестная задача: ' + msg.name)
        const t = performance.now()
        const result = fn(msg.args)
        post({ type: 'result', id: msg.id, result, ms: performance.now() - t })
        break
      }
      case 'sim:start': {
        const def = sims[msg.name]
        if (!def) throw new Error('Неизвестная симуляция: ' + msg.name)
        if (run) run.stopped = true
        run = { id: msg.id, def, state: def.init(msg.args), total: msg.total, paused: false, stopped: false, chunk: 64, lastPost: 0, t0: performance.now(), startDone: 0 }
        loop()
        break
      }
      case 'sim:pause':
        if (run && run.id === msg.id) {
          run.paused = true
          post({ type: 'sim:progress', id: run.id, snap: run.def.snapshot(run.state), done: run.def.done(run.state), total: run.total, finished: false, rate: 0 })
        }
        break
      case 'sim:resume':
        if (run && run.id === msg.id && run.paused) {
          run.paused = false; run.t0 = performance.now(); run.startDone = run.def.done(run.state)
          loop()
        }
        break
      case 'sim:stop':
        if (run && run.id === msg.id) { run.stopped = true; run = null }
        break
    }
  } catch (err) {
    post({ type: 'error', id: (msg as any).id, message: (err as Error).message })
  }
}
