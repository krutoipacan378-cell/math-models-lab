/** Ergodic-1 в браузере: ONNX Runtime, WebGPU или запасной WASM. Файл модели (около 4 МБ) грузится только при выборе модели. */
import * as ort from 'onnxruntime-web/webgpu'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import { mulberry32 } from '../lib/rng.ts'

type Meta = { version: string; trained: string; params: number; layers: number; d: number; heads: number; ctx: number; h: number; vol: number; coins: string[]; edges: number[]; vals: number[][] }
let P: Promise<{ s: ort.InferenceSession; m: Meta; device: string }> | null = null
async function open(base: string) {
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(mjsUrl, self.location.href).href }; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'
  const [m, b] = await Promise.all([fetch(base + 'data/quant/ergodic1.json').then((r) => { if (!r.ok) throw new Error('Модель Ergodic-1 не обучена.'); return r.json() as Promise<Meta> }), fetch(base + 'data/quant/ergodic1.onnx').then((r) => { if (!r.ok) throw new Error('Файл модели Ergodic-1 не загрузился.'); return r.arrayBuffer() })])
  const gpu = 'gpu' in self.navigator && !!(await (self.navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null))
  if (gpu) try { return { s: await ort.InferenceSession.create(b, { executionProviders: ['webgpu'], preferredOutputLocation: { present: 'gpu-buffer' } }), m, device: 'WebGPU' } } catch { /* ниже запасной вариант */ }
  return { s: await ort.InferenceSession.create(b, { executionProviders: ['wasm'] }), m, device: 'WASM' }
}
const i64 = (a: number[] | Int32Array, d: number[]) => new ort.Tensor('int64', BigInt64Array.from(a as number[], (x) => BigInt(x)), d)
const upper = (e: number[], z: number) => { let a = 0, b = e.length; while (a < b) { const m = (a + b) >> 1; if (e[m] <= z) a = m + 1; else b = m } return a }

/** Последние 96 доходностей → токены и час открытия следующей свечи, как при обучении. */
function encode(r: Float64Array, t: number, { ctx, vol, edges }: Meta) {
  const tok: number[] = [], hr: number[] = [], sec = Math.floor(t / 1000), n = r.length
  for (let i = n - ctx; i < n; i++) { let v = 0; for (let k = i - vol; k < i; k++) v += (r[k] * r[k]) / vol; tok.push(upper(edges, r[i] / Math.max(1e-5, Math.sqrt(v)))); hr.push(Math.floor((sec - (n - 1 - i) * 300) / 3600) % 24) }
  return { tok, hr, sec }
}
export type Explain = { tok: number[]; prob: Float32Array; vals: number[]; sigma: number; device: string }
/** Один проход сети без симуляции: что она прочитала и какое распределение следующего шага выдала. Для страницы «Как это работает». */
export async function explain(asset: string, r: Float64Array, t: number, base: string): Promise<Explain> {
  P ??= open(base); P.catch(() => { P = null }); const { s, m, device } = await P, { tok, hr } = encode(r, t, m), n = r.length
  const o = await s.run({ tok: i64(tok, [1, m.ctx]), hour: i64(hr, [1, m.ctx]), coin: i64([m.coins.indexOf(asset)], [1]), past: new ort.Tensor('float32', new Float32Array(0), [2 * m.layers, 1, m.heads, 0, m.d / m.heads]) })
  let v = 0; for (let k = n - m.vol; k < n; k++) v += (r[k] * r[k]) / m.vol
  return { tok, prob: Float32Array.from((await o.prob.getData()) as Float32Array), vals: m.vals.map((x) => x.reduce((a, b) => a + b, 0) / x.length), sigma: Math.max(1e-5, Math.sqrt(v)), device }
}

/** Память внимания на 128 путей занимает около 60 МБ. Она остаётся на видеокарте между шагами: копирование туда и обратно стоило минут. */
const BATCH = 128
export async function rollout({ asset, r, t, N, seed, base, onStep }: { asset: string; r: Float64Array; t: number; N: number; seed: number; base: string; onStep?: (k: number) => void }) {
  P ??= open(base); P.catch(() => { P = null }); const { s, m, device } = await P
  const c = m.coins.indexOf(asset), n = r.length, { ctx, h: H, vol, edges, vals } = m, SUB = vals[0].length
  if (c < 0) throw new Error('Ergodic-1 обучена только на монетах.')
  if (n < ctx + vol) throw new Error('Мало истории для Ergodic-1.')
  const { tok, hr, sec } = encode(r, t, m)
  const empty = new ort.Tensor('float32', new Float32Array(0), [2 * m.layers, 1, m.heads, 0, m.d / m.heads])
  const pre = await s.run({ tok: i64(tok, [1, ctx]), hour: i64(hr, [1, ctx]), coin: i64([c], [1]), past: empty })
  const p0 = (await pre.prob.getData()) as Float32Array, k0 = (await pre.present.getData(true)) as Float32Array
  const paths = new Float32Array(N * H), rng = mulberry32(seed), B = Math.min(N, BATCH), dh = m.d / m.heads, lay = 2 * m.layers, one = k0.length / lay
  for (let o = 0; o < N; o += B) {
    const b = Math.min(B, N - o), kv = new Float32Array(one * lay * b), hist = new Float64Array(b * vol), cum = new Float64Array(b), cur = new Int32Array(b)
    for (let l = 0; l < lay; l++) { const src = k0.subarray(l * one, (l + 1) * one); for (let i = 0; i < b; i++) kv.set(src, (l * b + i) * one) }
    for (let i = 0; i < b; i++) for (let k = 0; k < vol; k++) hist[i * vol + k] = r[n - vol + k]
    let past: ort.Tensor = new ort.Tensor('float32', kv, [lay, b, m.heads, ctx, dh]), prob = p0, same = true
    for (let h = 0; h < H; h++) {
      for (let i = 0; i < b; i++) {
        const off = same ? 0 : i * 256; let u = rng(), j = 0; while (j < 255 && (u -= prob[off + j]) > 0) j++
        const z = vals[j][Math.floor(rng() * SUB)]; let v = 0; for (let k = 0; k < vol; k++) v += hist[i * vol + k] ** 2 / vol
        const x = z * Math.max(1e-5, Math.sqrt(v)); cum[i] += x; paths[(o + i) * H + h] = cum[i]; hist[i * vol + (h % vol)] = x; cur[i] = j
      }
      if (h < H - 1) {
        const hour = Math.floor((sec + (h + 1) * 300) / 3600) % 24
        const y: ort.InferenceSession.OnnxValueMapType = await s.run({ tok: i64(cur, [b, 1]), hour: i64(new Int32Array(b).fill(hour), [b, 1]), coin: i64(new Int32Array(b).fill(c), [b]), past })
        past.dispose(); past = y.present as ort.Tensor; prob = (await (y.prob as ort.Tensor).getData()) as Float32Array; same = false
      }
      onStep?.((o + (b * (h + 1)) / H) / N)
    }
    past.dispose()
  }
  return { paths, device }
}
