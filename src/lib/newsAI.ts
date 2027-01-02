import { useSyncExternalStore } from 'react'
import type { AIResult } from './newsScore'

/** Хранилище ИИ-разбора новостей: воркер с моделями + кэш результатов в IndexedDB по id новости. */
type State = { results: Record<string, AIResult>; stage: 'idle' | 'loading' | 'ready' | 'error'; loaded: number; total: number; model: string; error: string; enabled: boolean }
let state: State = { results: {}, stage: 'idle', loaded: 0, total: 0, model: '', error: '', enabled: false }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
/** Сообщения воркера идут сотнями в секунду: копим их и перерисовываем экран не чаще трёх раз в секунду, иначе страница замирает. */
let late: Partial<State> = {}, timer = 0
const setLate = (p: Partial<State>) => { late = { ...late, ...p }; timer ||= window.setTimeout(() => { const x = late; late = {}; timer = 0; set(x) }, 350) }
/** Текущее состояние без подписки (для пошагового анализа по кнопке). */
export const newsAIState = () => state
export const useNewsAI = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)

// ── IndexedDB ────────────────────────────────────────────────────────────────
const DB = 'mml-news', STORE = 'ai'
/** Версия кэша: поменяйте, если изменился способ перевода или модель — старые записи перестанут использоваться. */
const VER = 'v2'
let dbp: Promise<IDBDatabase | null> | null = null
const db = () => (dbp ??= new Promise((res) => {
  try {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => res(r.result); r.onerror = () => res(null)
  } catch { res(null) }
}))
async function cacheGet(ids: string[]) {
  const d = await db(); if (!d) return {} as Record<string, AIResult>
  const tx = d.transaction(STORE, 'readonly'), st = tx.objectStore(STORE), out: Record<string, AIResult> = {}
  await Promise.all(ids.map((id) => new Promise<void>((res) => { const r = st.get(`${VER}:${id}`); r.onsuccess = () => { if (r.result) out[id] = r.result as AIResult; res() }; r.onerror = () => res() })))
  return out
}
async function cachePut(id: string, v: AIResult) {
  const d = await db(); if (!d) return
  d.transaction(STORE, 'readwrite').objectStore(STORE).put(v, `${VER}:${id}`)
}

// ── Воркер ───────────────────────────────────────────────────────────────────
let worker: Worker | null = null
const asked = new Set<string>()
function spawn() {
  if (worker) return worker
  worker = new Worker(new URL('./newsAI.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data
    if (m.type === 'progress') setLate({ loaded: m.loaded, total: m.total, model: m.model })
    else if (m.type === 'stage') set({ stage: m.stage })
    else if (m.type === 'error') set({ stage: 'error', error: m.message })
    else if (m.type === 'result') { const v: AIResult = { ru: m.ru, probs: m.probs }; setLate({ results: { ...state.results, ...late.results, [m.id]: v } }); cachePut(m.id, v) }
  }
  return worker
}

/** Разрешить загрузку моделей (на телефоне — по кнопке, на компьютере — сразу). */
export const enableNewsAI = () => set({ enabled: true })
export const autoEnable = () => typeof window !== 'undefined' && !window.matchMedia('(max-width: 768px)').matches && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData

/** Запросить разбор: сначала из кэша, остальное — в воркер. */
export async function requestAnalysis(items: { id: string; title: string }[]) {
  const fresh = items.filter((i) => !state.results[i.id] && !asked.has(i.id))
  if (!fresh.length) return
  fresh.forEach((i) => asked.add(i.id))
  const cached = await cacheGet(fresh.map((i) => i.id))
  if (Object.keys(cached).length) set({ results: { ...state.results, ...late.results, ...cached } })
  const rest = fresh.filter((i) => !cached[i.id])
  if (rest.length && state.enabled) spawn().postMessage({ type: 'analyze', items: rest })
  else rest.forEach((i) => asked.delete(i.id))
}

// Только в режиме разработки: прогон тестовых заголовков из консоли / автотеста.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__mmlNewsTest = async (list: { title: string; source: string; kw: string }[]) => {
    const { newsId, score } = await import('./newsScore')
    enableNewsAI()
    const items = list.map((x) => ({ ...x, id: newsId(x.title, 'test') }))
    await requestAnalysis(items)
    while (items.some((i) => !state.results[i.id]) && state.stage !== 'error') await new Promise((r) => setTimeout(r, 300))
    return items.map((i) => { const r = state.results[i.id]; if (!r) return { title: i.title, error: state.error }; const s = score(i.title, i.source, r, new RegExp(i.kw, 'i')); return { title: i.title, ru: r.ru, dir: s.dir, strength: s.strength, event: s.event.label, quote: s.quote, probs: r.probs } })
  }
}
