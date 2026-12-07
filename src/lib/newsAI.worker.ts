/// <reference lib="webworker" />
/** Web Worker: FinBERT (тональность) и opus-mt-en-ru (перевод) через transformers.js. Модели качаются один раз и кэшируются браузером. */
import { env, pipeline, type ProgressInfo } from '@huggingface/transformers'

env.allowLocalModels = false
// один поток: остальные ядра остаются странице, интерфейс не тормозит
if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1

type Req = { type: 'analyze'; items: { id: string; title: string }[] }
const post = (m: unknown) => (self as unknown as Worker).postMessage(m)

const files = new Map<string, { loaded: number; total: number }>()
const progress = (model: string) => (p: ProgressInfo) => {
  if (p.status === 'progress') { files.set(p.file + model, { loaded: p.loaded, total: p.total }) }
  let L = 0, T = 0
  for (const f of files.values()) { L += f.loaded; T += f.total }
  post({ type: 'progress', model, loaded: L, total: T })
}

let clf: Promise<any> | null = null, tr: Promise<any> | null = null // eslint-disable-line @typescript-eslint/no-explicit-any
const getClf = () => (clf ??= pipeline('text-classification', 'Xenova/finbert', { dtype: 'q8', progress_callback: progress('FinBERT') }))
const getTr = () => (tr ??= pipeline('translation', 'Xenova/opus-mt-en-ru', { dtype: 'q8', progress_callback: progress('opus-mt-en-ru') }))

/** Имена, которые нельзя приводить к строчным при переводе. */
const KEEP = /^(Nvidia|Tesla|Apple|Microsoft|Palantir|Solana|Ethereum|Toncoin|Telegram|SpaceX|Starlink|Amazon|Google|Alphabet|Meta|Netflix|Broadcom|Coinbase|Binance|Goldman|Sachs|JPMorgan|Berkshire|Musk|Powell|Trump|Biden|China|Chinese|Europe|European|America|American|Wall|Street|Fed|Bloomberg|Reuters|Trump's|Musk's|Nvidia's|Tesla's|Apple's|Microsoft's|Google's|Amazon's|Meta's|Coca-Cola|McDonald's|Japan|India|Russia|Ukraine|Israel|Iran|Texas|California|Washington|London|Mr|Mrs|Dr|Q[1-4]|January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/
/** Заголовки В Стиле Title Case машинный перевод понимает плохо — приводим к обычному предложению. */
export function prepForTranslation(t: string) {
  let s = t.trim()
  const words = s.split(/\s+/), long = words.filter((w) => /^[A-Za-z]/.test(w) && w.length > 3)
  const caps = long.filter((w) => /^[A-Z][a-z]/.test(w)).length
  if (long.length >= 2 && caps / long.length >= 0.6) s = words.map((w, i) => (i === 0 || KEEP.test(w.replace(/[^A-Za-z'.-]/g, '')) || /^[A-Z0-9]{2,}/.test(w) ? w : /^[A-Z][a-z]/.test(w) ? w[0].toLowerCase() + w.slice(1) : w)).join(' ')
  s = s.replace(/(^|[^\w])(?<!\b(is|are|was|were) )(down|up) (\d[\d.,]*\s?%)/gi, (_m, a, _b, d, n) => `${a}is ${d.toLowerCase()} ${n}`)
  return /[.!?…»"”]$/.test(s) ? s : s + '.'
}

const queue: { id: string; title: string }[] = []
let busy = false
async function pump() {
  if (busy) return
  busy = true
  try {
    post({ type: 'stage', stage: 'loading' })
    const [c, t] = await Promise.all([getClf(), getTr()])
    post({ type: 'stage', stage: 'ready' })
    while (queue.length) {
      const it = queue.shift()!
      const out = (await c(it.title, { top_k: 3 })) as { label: string; score: number }[]
      const probs = { positive: 0, negative: 0, neutral: 0 }
      for (const o of out) probs[o.label.toLowerCase() as keyof typeof probs] = o.score
      const ru = ((await t(prepForTranslation(it.title), { max_new_tokens: 72 })) as { translation_text: string }[])[0]?.translation_text ?? ''
      post({ type: 'result', id: it.id, ru, probs })
      await new Promise((r) => setTimeout(r, 30)) // пауза между новостями
    }
  } catch (e) {
    post({ type: 'error', message: String((e as Error)?.message ?? e) })
  } finally { busy = false }
}

self.onmessage = (e: MessageEvent<Req>) => {
  if (e.data.type === 'analyze') {
    const have = new Set(queue.map((q) => q.id))
    for (const it of e.data.items) if (!have.has(it.id)) queue.push(it)
    pump()
  }
}
