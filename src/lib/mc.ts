import type { ConvPoint } from '../components/charts'

/** Логарифмически прореженная история сходимости (≈ 30 точек на декаду). */
export class ConvLog {
  history: ConvPoint[] = []
  private next = 10
  constructor(private ratio = 1.08) {}
  due(n: number) { return n >= this.next }
  push(n: number, est: number, half: number) {
    if (Number.isFinite(est)) this.history.push({ n, est, lo: est - half, hi: est + half })
    this.next = Math.max(n + 1, Math.ceil(this.next * this.ratio))
  }
}

/** Ограниченный буфер-«дельта» для передачи новых точек в UI. */
export function pushCapped(buf: number[], cap: number, ...vals: number[]) {
  if (buf.length < cap) buf.push(...vals)
}
