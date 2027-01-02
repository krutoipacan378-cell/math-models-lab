import { useEffect, useRef, useState } from 'react'
import type { ModelId } from './engine'
import type { Req, Res } from './worker'
import { assetById } from '../lib/assets'
import { type AiFile, type Hist, type SummaryFile, quantFile } from './data'

let w: Worker | null = null, seq = 0
const wait = new Map<number, { ok: (r: Res) => void; no: (e: Error) => void; step?: (k: number) => void }>()
function worker() {
  if (!w) {
    w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<Res & { step?: number }>) => { const p = wait.get(e.data.id); if (!p) return; if (e.data.step !== undefined) { p.step?.(e.data.step); return } wait.delete(e.data.id); if (e.data.error) p.no(new Error(e.data.error)); else p.ok(e.data) }
    w.onerror = () => { wait.forEach((p) => p.no(new Error('Расчёт не запустился.'))); wait.clear(); w = null }
  }
  return w
}
export type { Explain } from './ergodic'
export const explain = (h: Hist) => new Promise<import('./ergodic').Explain>((ok, no) => { const id = ++seq; wait.set(id, { ok: (r) => ok((r as unknown as { explain: import('./ergodic').Explain }).explain), no }); worker().postMessage({ id, explain: true, asset: h.id, r: h.r.slice(-1000), t: h.t[h.t.length - 1], base: new URL(import.meta.env.BASE_URL, location.href).href }) })
export type Ask = { model: ModelId; H: number; N: number; W?: number; R?: number; back?: number; cols?: number; rows?: number; step?: (k: number) => void }
export type Forecast = Res & { h: Hist; model: ModelId; back: number; seed: number; H: number }
/** Один прогноз. Случайность задана временем последней закрытой свечи: те же данные дают тот же результат. */
export async function forecast(h: Hist, a: Ask): Promise<Forecast> {
  const n = h.c.length, back = Math.min(a.back ?? h.mode.ctx, n - 1), s0 = h.c[n - 1], ln = (c: number) => Math.log(c / s0), last = h.t[n - 1], seed = Math.floor(last / 300000) >>> 0
  const garch = h.mode.kind === 'crypto' ? (await quantFile<SummaryFile>('summary.json').catch(() => null))?.assets[h.id]?.garch : undefined // у монет параметры подобраны на 30 днях
  const nets = a.model === 'ai' ? (await quantFile<AiFile>('ai.json')).nets[a.H] : undefined
  const q: Req = { id: ++seq, model: a.model, asset: h.id, r: h.r.slice(-1000), t: last, H: a.H, N: a.N, seed, volWin: h.mode.vol, garch, drift: h.mode.kind === 'daily', nets, group: assetById(h.id)?.group ?? '', W: a.W ?? 8, R: a.R ?? 8, hist: [ln(Math.min(s0, ...h.l.slice(n - back))), ln(Math.max(s0, ...h.h.slice(n - back)))], cols: a.cols ?? Math.min(a.H, 24), rows: a.rows ?? 26, base: new URL(import.meta.env.BASE_URL, location.href).href }
  return new Promise((ok, no) => { wait.set(q.id, { ok: (r) => ok({ ...r, h, model: a.model, back, seed, H: a.H }), no, step: a.step }); worker().postMessage(q) })
}
/** Ряд, обрезанный на k шагов назад: прогноз «как будто тогда», только по данным того момента. */
export const cut = (h: Hist, k: number): Hist => { const n = h.c.length - k, f = (x: number[]) => x.slice(0, n); return { ...h, t: f(h.t), o: f(h.o), h: f(h.h), l: f(h.l), c: f(h.c), v: f(h.v), r: h.r.slice(0, n - 1), price: h.c[n - 1], priceAt: h.t[n - 1] } }
export function useForecast(h: Hist | null, a: Omit<Ask, 'step'>) {
  const [s, set] = useState<{ f: Forecast | null; error: string; busy: boolean; step: number }>({ f: null, error: '', busy: false, step: 0 }), run = useRef(0)
  const last = h ? h.t[h.t.length - 1] : 0
  useEffect(() => {
    if (!h) { run.current++; set({ f: null, error: '', busy: false, step: 0 }); return }
    const me = ++run.current
    // чужие числа под именем нейросети не показываем: вместо них ход расчёта
    set((p) => ({ f: p.f?.h.id === h.id && ((a.model !== 'ergo' && a.model !== 'ai') || p.f.model === a.model) ? p.f : null, error: '', busy: true, step: 0 }))
    forecast(h, { ...a, step: (k) => me === run.current && set((p) => ({ ...p, step: k })) }).then((f) => me === run.current && set({ f, error: '', busy: false, step: 0 }), (e) => me === run.current && set({ f: null, error: (e as Error).message, busy: false, step: 0 }))
  }, [h?.id, last, a.model, a.H, a.N, a.W, a.R, a.back, a.rows, a.cols]) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}
