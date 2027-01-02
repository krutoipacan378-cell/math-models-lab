import { useSyncExternalStore } from 'react'
import { load as read, save } from '../lib/storage'
import type { In, Msg, Out } from './llm.worker'

/** Веса Qwen 3.5 (Apache 2.0) с Hugging Face; версия закреплена, чтобы ответы не менялись сами. */
export const BRAINS = {
  smart: { name: 'Умный', repo: 'onnx-community/Qwen3.5-4B-ONNX-OPT', rev: 'bb072268d0912bdc5cf4f41c8c6f53a03fd68624', size: '2,8 ГБ', note: 'лучше понимает разговорную речь, нужна видеокарта от 6 ГБ' },
  fast: { name: 'Быстрый', repo: 'onnx-community/Qwen3.5-2B-ONNX-OPT', rev: 'ed446636739bf426e73c5a00714fd8e010d36c21', size: '1,4 ГБ', note: 'понимает вопрос и болтает, а цифры и новости отдаёт готовым текстом сайта' },
} as const
export type Brain = keyof typeof BRAINS
type State = { stage: 'off' | 'loading' | 'ready' | 'error'; brain: Brain; loaded: number; total: number; error: string; gpu: boolean | null }
let state: State = { stage: 'off', brain: read<Brain>('ai-brain', 'smart') in BRAINS ? read<Brain>('ai-brain', 'smart') : 'smart', loaded: 0, total: 0, error: '', gpu: null }
const subs = new Set<() => void>(), set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
export const useLLM = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state)
export const llmReady = () => state.stage === 'ready'

let w: Worker | null = null, seq = 0
const jobs = new Map<number, { part?: (t: string) => void; ok: (t: string) => void; no: (e: Error) => void }>()
const drop = (why: string) => { jobs.forEach((j) => j.no(new Error(why))); jobs.clear(); w?.terminate(); w = null }
/** Есть ли у браузера видеокарта. Один раз за загрузку страницы. */
export async function probe() { if (state.gpu !== null) return state.gpu; const g = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu, ok = !!(await g?.requestAdapter().catch(() => null)); set({ gpu: ok }); return ok }
export const wanted = () => read('ai-on', false)
export async function turnOn(brain: Brain = state.brain) {
  if (state.stage === 'loading' || (state.stage === 'ready' && state.brain === brain)) return
  drop('перезапуск'); save('ai-brain', brain); set({ stage: 'loading', brain, loaded: 0, total: 0, error: '' })
  if (!(await probe())) { set({ stage: 'error', error: 'Браузер не даёт доступ к видеокарте. Нужен свежий Chrome или Edge на компьютере.' }); return }
  w = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' }); const me = w
  const fail = (m: string) => { if (w !== me) return; drop(m); save('ai-on', false); set({ stage: 'error', error: /no-webgpu/.test(m) ? 'Браузер не даёт доступ к видеокарте.' : /memory|buffer|lost|OOM/i.test(m) ? 'Видеокарте не хватило памяти. Закрой другие вкладки или выбери «Быстрый».' : /fetch|network|load/i.test(m) ? 'Не скачалось. Проверь интернет и нажми ещё раз: уже скачанные файлы сохранились.' : 'ИИ не запустился: ' + m.slice(0, 140) }) }
  me.onerror = (e) => fail(e.message || 'worker')
  me.onmessage = (e: MessageEvent<Out>) => {
    const m = e.data
    if (m.type === 'progress') set({ loaded: m.loaded, total: m.total })
    else if (m.type === 'ready') { save('ai-on', true); set({ stage: 'ready' }) }
    else if (m.type === 'fail') fail(m.message)
    else { const j = jobs.get(m.id); if (m.type === 'part') { j?.part?.(m.text); return } jobs.delete(m.id); if (m.type !== 'error') j?.ok(m.text); else { j?.no(new Error(m.message)); if (/device|lost|memory|buffer/i.test(m.message)) fail(m.message) } }
  }
  me.postMessage({ type: 'load', repo: BRAINS[brain].repo, rev: BRAINS[brain].rev } satisfies In)
}
/** Выключить и освободить видеопамять. Скачанные файлы остаются в браузере. */
export function turnOff() { drop('выключено'); save('ai-on', false); set({ stage: 'off' }) }
export const halt = () => w?.postMessage({ type: 'stop' } satisfies In)
export const say = (messages: Msg[], max: number, part?: (t: string) => void) => new Promise<string>((ok, no) => { if (!w || state.stage !== 'ready') { no(new Error('ИИ выключен')); return } const id = ++seq; jobs.set(id, { part, ok, no }); w.postMessage({ type: 'gen', id, messages, max } satisfies In) })
/** Стереть скачанные веса. */
export async function wipe() { turnOff(); for (const k of await caches.keys()) if (k.startsWith('transformers')) { const c = await caches.open(k); for (const r of await c.keys()) if (/Qwen3\.5/.test(r.url)) await c.delete(r) } }
