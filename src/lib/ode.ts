/** Classic 4th-order Runge–Kutta integrator. */
export type Deriv = (t: number, y: number[]) => number[]

export function rk4Step(f: Deriv, t: number, y: number[], h: number): number[] {
  const n = y.length
  const k1 = f(t, y)
  const y2 = new Array(n); for (let i = 0; i < n; i++) y2[i] = y[i] + (h / 2) * k1[i]
  const k2 = f(t + h / 2, y2)
  const y3 = new Array(n); for (let i = 0; i < n; i++) y3[i] = y[i] + (h / 2) * k2[i]
  const k3 = f(t + h / 2, y3)
  const y4 = new Array(n); for (let i = 0; i < n; i++) y4[i] = y[i] + h * k3[i]
  const k4 = f(t + h, y4)
  const out = new Array(n)
  for (let i = 0; i < n; i++) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])
  return out
}

/** Integrate from t0 to t1 with step h; returns arrays of t and states. */
export function rk4(f: Deriv, y0: number[], t0: number, t1: number, h: number, clamp?: (y: number[]) => number[]) {
  const steps = Math.max(1, Math.ceil((t1 - t0) / h))
  const dt = (t1 - t0) / steps
  const ts = [t0]
  const ys = [y0.slice()]
  let y = y0.slice()
  for (let i = 1; i <= steps; i++) {
    y = rk4Step(f, t0 + (i - 1) * dt, y, dt)
    if (clamp) y = clamp(y)
    ts.push(t0 + i * dt)
    ys.push(y)
  }
  return { t: ts, y: ys }
}
