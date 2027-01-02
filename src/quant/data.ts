/** Цены для прогноза: 5-минутные свечи монет с Binance, дневные ряды остальных активов те же, что в «Анализе». */
import { useCallback, useEffect, useState } from 'react'
import { assetById, REGISTRY, type RegistryAsset } from '../lib/assets'
import { nyTime, usOpenNow } from '../lib/liveBars'
import { fmtDate, loadSeries } from '../lib/marketData'
import { load, save } from '../lib/storage'
import type { Net } from './corrector'
import { CRYPTO, DAILY, logReturns, type Garch, type Mode } from './engine'

export type Hist = { id: string; mode: Mode; t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[]; r: Float64Array; source: string; price: number; priceAt: number; stale?: boolean }
export const modeOf = (a: RegistryAsset) => (a.group === 'crypto' ? CRYPTO : DAILY)
/** Почему прогноза нет: текст показывается человеку как есть. */
export class NoForecast extends Error {}

const HOSTS = ['https://data-api.binance.vision/api/v3', 'https://api.binance.com/api/v3', 'https://fapi.binance.com/fapi/v1']
async function get<T>(u: string, ms = 7000): Promise<T> { const r = await fetch(u, { signal: AbortSignal.timeout(ms), cache: 'no-store' }); if (!r.ok) throw new Error(`${new URL(u).hostname}: код ${r.status}`); return (await r.json()) as T }

async function crypto5m(a: RegistryAsset): Promise<Hist> {
  let err: unknown
  // спот Toncoin на Binance закрыт: его цена берётся из бессрочного контракта
  for (const h of a.id === 'ton' ? [HOSTS[2]] : HOSTS) try {
    const k = await get<unknown[][]>(`${h}/klines?symbol=${a.id === 'ton' ? 'GRAMUSDT' : a.binance}&interval=5m&limit=1000`)
    if (k.length < 110) throw new NoForecast(`Мало истории: ${k.length} свечей.`)
    const last = Number(k[k.length - 1][4]), now = Date.now(), done = k.filter((x) => Number(x[6]) < now), n = (i: number) => done.map((x) => Number(x[i])) // незакрытую свечу не берём
    const c = n(4)
    return { id: a.id, mode: CRYPTO, t: n(0).map((x) => x + 300000), o: n(1), h: n(2), l: n(3), c, v: n(7), r: logReturns(c), source: h.includes('fapi') ? 'Binance Futures' : 'Binance', price: last, priceAt: now }
  } catch (e) { err = e; if (e instanceof NoForecast) throw e }
  throw err
}
async function daily(a: RegistryAsset): Promise<Hist> {
  const s = await loadSeries(a.id)
  if (!s) throw new NoForecast('Торгов нет, прогноз не строим.')
  const ny = nyTime(Date.now()).d; let n = s.t.length
  if (s.last === ny && usOpenNow()) n-- // сегодняшний день ещё не закрыт
  if (n < DAILY.ctx + 1) throw new NoForecast(`Мало истории: ${n} торговых дней, для прогноза нужно ${DAILY.ctx + 1}.`)
  const k = Math.max(0, n - 1500), cut = (x: number[]) => x.slice(k, n), c = cut(s.c)
  return { id: a.id, mode: DAILY, t: s.t.slice(k, n).map((d) => Date.parse(d + 'T00:00:00Z')), o: cut(s.o), h: cut(s.h), l: cut(s.l), c, v: cut(s.v), r: logReturns(c), source: s.source, price: c[c.length - 1], priceAt: Date.parse(s.t[n - 1] + 'T00:00:00Z') }
}
const mem = new Map<string, { at: number; p: Promise<Hist> }>()
export function loadHist(id: string, maxAge = 20000): Promise<Hist> {
  const a = assetById(id)!, m = mem.get(id)
  if (m && Date.now() - m.at < (a.group === 'crypto' ? maxAge : 600000)) return m.p
  const p = (a.group === 'crypto' ? crypto5m(a) : daily(a)).then((h) => { if (a.group === 'crypto') save('q:' + id, { ...h, r: [], mode: undefined, t: h.t.slice(-300), o: h.o.slice(-300), h: h.h.slice(-300), l: h.l.slice(-300), c: h.c.slice(-300), v: h.v.slice(-300) }); return h })
    .catch((e) => {
      const old = load<Hist | null>('q:' + id, null) // источник не ответил: показываем последние сохранённые данные с их временем
      if (e instanceof NoForecast || !old?.c?.length) throw e
      return { ...old, mode: CRYPTO, r: logReturns(old.c), stale: true }
    })
  mem.set(id, { at: Date.now(), p }); p.catch(() => mem.delete(id))
  return p
}
export type Load<T> = { data: T | null; error: string; loading: boolean }
/** every: как часто перечитывать (только для монет и только пока вкладка видна). */
export function useHist(id: string, every = 30000): Load<Hist> & { reload: () => void } {
  const [s, set] = useState<Load<Hist> & { id: string }>({ data: null, error: '', loading: true, id })
  const [n, bump] = useState(0)
  useEffect(() => {
    let on = true, tm = 0
    const run = async (first: boolean) => {
      if (first || !document.hidden) try { const d = await loadHist(id, first ? 20000 : 0); if (on) set({ data: d, error: '', loading: false, id }) } catch (e) { if (on) set((p) => ({ data: p.id === id ? p.data : null, error: e instanceof NoForecast ? e.message : 'Источник цен сейчас недоступен.', loading: false, id })) }
      if (on && assetById(id)?.group === 'crypto') tm = window.setTimeout(() => run(false), every)
    }
    void run(true); return () => { on = false; clearTimeout(tm) }
  }, [id, every, n])
  return { ...(s.id === id ? s : { data: null, error: '', loading: true }), reload: useCallback(() => { mem.delete(id); bump((x) => x + 1) }, [id]) }
}

/* ───────── общий выбор актива: один на «Сегодня», «Прогноз» и «Проверку» ───────── */
const subs = new Set<(id: string) => void>()
let cur = load<string>('q-asset', 'btc'); if (!assetById(cur)) cur = 'btc'
export const setAsset = (id: string) => { if (!assetById(id)) return; cur = id; save('q-asset', id); subs.forEach((f) => f(id)) }
export function useAsset() { const [id, set] = useState(cur); useEffect(() => { subs.add(set); set(cur); return () => { subs.delete(set) } }, []); return assetById(id) ?? REGISTRY[0] }

/* ───────── готовые расчёты (scripts/backtest.ts, scripts/signals.ts) ───────── */
export type Stat = { brier: number; logloss: number; ls: number; crps: number; cov: { k: number; ci: [number, number]; w: number }[]; hit: number; hitCi: [number, number]; edge: [number, number, number, number]; vsGarch: [number, number, number, number] | null; pHolm: number }
export type HStat = { n: number; from: number; to: number; up: number; m: Record<string, Stat>; race: { s: number; k: number; said: number[]; was: number[]; ci: [number, number][] }[] }
export type AssetStat = { name?: string; skip?: string; mode?: string; h?: Record<string, HStat>; garch?: Garch; garchTo?: number; def?: 'garch' | 'ergo' | 'ai' }
/** Обученные сети ИИ-корректора по срокам (scripts/corrector.ts). */
export type AiFile = { made: string; to: number; samples: Record<string, number>; nets: Record<string, Net[]> }
export type SummaryFile = { assets: Record<string, AssetStat>; made: string; paths: number }
export type Detail = { id: string; h: Record<string, { t: number[]; s: number[]; r: number[]; m: Record<string, { p: number[]; q?: number[][] }> }> }
const files = new Map<string, Promise<unknown>>()
export const quantFile = <T,>(name: string): Promise<T> => { let p = files.get(name); if (!p) { p = get<T>(new URL(`${import.meta.env.BASE_URL}data/quant/${name}`, location.href).href, 30000); files.set(name, p); p.catch(() => files.delete(name)) } return p as Promise<T> }
export function useFile<T>(name: string | null): Load<T> {
  const [s, set] = useState<Load<T> & { name: string | null }>({ data: null, error: '', loading: true, name })
  useEffect(() => { if (!name) return; let on = true; quantFile<T>(name).then((d) => on && set({ data: d, error: '', loading: false, name }), () => on && set({ data: null, error: 'Файл расчётов не загрузился.', loading: false, name })); return () => { on = false } }, [name])
  return s.name === name ? s : { data: null, error: '', loading: true }
}

/** Изменение цены: у монет за сутки, у остальных за последний торговый день. */
export const change = (h: Hist) => { const k = h.mode.kind === 'crypto' ? 289 : 2, ref = h.c[h.c.length - k]; return ref ? h.price / ref - 1 : 0 }

/* ───────── подписи ───────── */
export const money = (v: number) => (v >= 1000 ? v.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) : v >= 10 ? v.toFixed(2).replace('.', ',') : v.toPrecision(4).replace('.', ','))
export const pc = (x: number, d = 1) => (x * 100).toFixed(d).replace('.', ',').replace('-', '−') + '\u00a0%'
export const spc = (x: number, d = 2) => (x > 0 ? '+' : '') + pc(x, d)
export const days = (n: number) => { const a = n % 10, b = n % 100; return `${n} ${a === 1 && b !== 11 ? 'день' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'дня' : 'дней'}` }
export const hName = (m: Mode, H: number) => (m.kind === 'crypto' ? '2 часа' : H === 1 ? '1 торговый день' : `${H} торговых дней`)
export const when = (m: Mode, ms: number) => (m.kind === 'crypto' ? new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : fmtDate(new Date(ms).toISOString().slice(0, 10)))
export const MODEL_NAME: Record<string, string> = { rw: 'Случайное блуждание', garch: 'GARCH', boot: 'Бутстрап', ergo: 'Ergodic-1', ai: 'GARCH + ИИ' }
/** Модель по умолчанию: ИИ-корректор там, где на проверке он оказался точнее чистой GARCH, иначе GARCH. */
export const bestModel = (s: AssetStat | undefined, H: number) => (H !== 20 && (s?.h?.[H]?.m.ai?.vsGarch?.[0] ?? 0) > 0 ? 'ai' as const : 'garch' as const)
