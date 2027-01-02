/// <reference lib="webworker" />
/** Считает пути и плотность вне основного потока: интерфейс не зависает и на 10 240 путях. */
import { cells, fitGarch, raster, simulate, stepVol, summarize, terminal, type Garch, type ModelId, type Summary } from './engine'
// пути нейросети считаются секунды: при смене масштаба графика берём готовые
let ergoMemo: { key: string; paths: Float32Array; device: string } | null = null

export type Req = { id: number; model: ModelId; asset: string; r: Float64Array; t: number; H: number; N: number; seed: number; volWin: number; garch?: Garch; drift: boolean; W: number; R: number; hist: [number, number]; cols: number; rows: number; base: string }
export type Res = { id: number; error?: string; paths: Float32Array; sum: Summary; dens: Float32Array; cells: Float32Array; W: number; R: number; cols: number; rows: number; y0: number; y1: number; garch: Garch; ms: number; hist: Float32Array; vol: Float32Array; device?: string }
const fits = new Map<string, Garch>()

self.onmessage = async (e: MessageEvent<Req>) => {
  const q = e.data, t0 = performance.now(), post = self as unknown as Worker
  try {
    if ((q as { explain?: boolean }).explain) { const m = await import('./ergodic'); post.postMessage({ id: q.id, explain: await m.explain(q.asset, q.r, q.t, q.base) }); return }
    const key = q.asset + q.r.length + ':' + q.r[q.r.length - 1]
    const garch = q.garch ?? fits.get(key) ?? fitGarch(q.r.slice(-1000), q.drift); fits.set(key, garch)
    let paths: Float32Array, device: string | undefined
    if (q.model === 'ergo') { const m = await import('./ergodic'), key = [q.asset, q.t, q.N, q.seed].join(); const x = ergoMemo?.key === key ? ergoMemo : { key, ...(await m.rollout({ asset: q.asset, r: q.r, t: q.t, N: q.N, seed: q.seed, base: q.base, onStep: (k) => post.postMessage({ id: q.id, step: k }) })) }; ergoMemo = { ...x, paths: x.paths.slice() }; paths = x.paths; device = x.device }
    else paths = simulate({ model: q.model, r: q.r, H: q.H, N: q.N, seed: q.seed, volWin: q.volWin, garch, mu: q.drift ? garch.mu : 0 })
    const sum = summarize(paths, q.H), s = terminal(paths, q.H).sort(), pad = (s[Math.floor(s.length * 0.997)] - s[Math.floor(s.length * 0.003)]) * 0.06
    const y0 = Math.min(q.hist[0], s[Math.floor(s.length * 0.003)]) - pad, y1 = Math.max(q.hist[1], s[Math.floor(s.length * 0.997)]) + pad
    const dens = raster(paths, q.H, q.W, q.R, y0, y1), cl = cells(paths, q.H, q.cols, q.rows, y0, y1)
    const res: Res = { id: q.id, paths, sum, dens, cells: cl, W: q.W, R: q.R, cols: q.cols, rows: q.rows, y0, y1, garch, hist: s, vol: stepVol(paths, q.H), ms: performance.now() - t0, device }
    post.postMessage(res, [paths.buffer, dens.buffer, cl.buffer, s.buffer] as Transferable[])
  } catch (err) { post.postMessage({ id: q.id, error: (err as Error).message }) }
}
