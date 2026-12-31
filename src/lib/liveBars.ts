/**
 * Живые цены акций, фондов и металлов: 30-минутные свечи бессрочных контрактов Binance складываются в дневные
 * по часам торгов Нью-Йорка и продолжают историю Yahoo Finance из файла сайта.
 * Контракт чуть отличается от самой бумаги (обычно на 0,1–0,2%), поэтому ряд приводится к уровню Yahoo
 * по медиане последних общих закрытий. Нет контракта или общих дней — ряд не меняется.
 */
import type { Series } from './marketData'

const P2 = (n: number) => String(n).padStart(2, '0')
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export function nyTime(ms: number) {
  const p: Record<string, string> = {}
  for (const x of NY.formatToParts(ms)) p[x.type] = x.value
  return { d: `${p.year}-${p.month}-${p.day}`, m: Number(p.hour) * 60 + Number(p.minute) }
}
const dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay()

/** Праздники биржи США в году (дни без торгов). */
export function holidays(y: number): Set<string> {
  const iso = (m: number, d: number) => `${y}-${P2(m)}-${P2(d)}`
  const nth = (m: number, wd: number, n: number) => iso(m, 1 + ((wd - dow(iso(m, 1)) + 7) % 7) + (n - 1) * 7)
  const fix = (m: number, d: number) => { const w = dow(iso(m, d)); return new Date(Date.UTC(y, m - 1, d + (w === 6 ? -1 : w === 0 ? 1 : 0))).toISOString().slice(0, 10) }
  // Пасха (григорианский алгоритм) − 2 дня = Страстная пятница
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), s = h + l - 7 * m + 114
  const good = new Date(Date.UTC(y, Math.floor(s / 31) - 1, (s % 31) + 1 - 2)).toISOString().slice(0, 10)
  const mem = P2(31 - ((dow(iso(5, 31)) + 6) % 7))
  const out = [nth(1, 1, 3), nth(2, 1, 3), good, `${y}-05-${mem}`, fix(6, 19), fix(7, 4), nth(9, 1, 1), nth(11, 4, 4), fix(12, 25)]
  if (dow(iso(1, 1)) !== 6) out.push(fix(1, 1)) // если 1 января — суббота, пятницу биржа не закрывает
  return new Set(out)
}
const isOpenDay = (d: string) => { const w = dow(d); return w > 0 && w < 6 && !holidays(Number(d.slice(0, 4))).has(d) }
/** Минута закрытия по Нью-Йорку: 16:00, в короткие дни 13:00. */
function closeMin(d: string) {
  const md = d.slice(5), y = Number(d.slice(0, 4))
  const thanks = [...holidays(y)].find((x) => x.slice(5, 7) === '11')!
  const black = new Date(Date.parse(thanks + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10)
  return d === black || ((md === '12-24' || md === '07-03') && isOpenDay(d)) ? 780 : 960
}
export const usOpenNow = (now = Date.now()) => { const x = nyTime(now); return isOpenDay(x.d) && x.m >= 570 && x.m < closeMin(x.d) }

export type K = [number, number, number, number, number] // время, o, h, l, c
/** 30-минутные свечи → торговые дни. Металлы: сутки с 18:00 до 17:00 Нью-Йорка, остальное — основная сессия. */
export function toDays(k: K[], metal: boolean) {
  const out = new Map<string, { o: number; h: number; l: number; c: number }>()
  for (const [t, o, h, l, c] of k) {
    const x = nyTime(metal ? t + 6 * 3600000 : t)
    if (!isOpenDay(x.d) || (!metal && (x.m < 570 || x.m >= closeMin(x.d)))) continue
    const d = out.get(x.d)
    if (d) { d.h = Math.max(d.h, h); d.l = Math.min(d.l, l); d.c = c } else out.set(x.d, { o, h, l, c })
  }
  return out
}

export function mergeLive(s: Series, k: K[], metal: boolean, label: string): Series | null {
  const days = toDays(k, metal), n = s.t.length, upd = Date.parse(s.updated)
  // последний день файла «закрыт», если файл снят позже закрытия торгов (с запасом 15 минут)
  const u = nyTime(upd), last = s.t[n - 1], full = u.d > last || (u.d === last && u.m >= (metal ? 1020 : closeMin(last)) + 15)
  const end = full ? n : n - 1, r: number[] = []
  for (let i = end - 1; i >= Math.max(0, end - 5); i--) { const d = days.get(s.t[i]); if (d) r.push(s.c[i] / d.c) }
  if (r.length < 2) return null
  r.sort((a, b) => a - b)
  const f = r.length % 2 ? r[r.length >> 1] : (r[r.length / 2 - 1] + r[r.length / 2]) / 2
  if (Math.abs(f - 1) > 0.03) return null
  const from = s.t[end - 1], add = [...days].filter(([d]) => d > from).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const cut = <T,>(a: T[], b: T[]) => [...a.slice(0, end), ...b]
  if (!add.length) return full ? { ...s, liveAt: new Date().toISOString() } : null
  const base = { ...s, liveAt: new Date().toISOString(), updated: new Date().toISOString(), last: add[add.length - 1][0], source: `${s.source} + живая цена: ${label}` }
  const old = (d: string) => (!full && d === last ? n - 1 : -1)
  return {
    ...base,
    t: cut(s.t, add.map((x) => x[0])),
    // открытие и размах неполного дня из файла сохраняем: они с самой биржи
    o: cut(s.o, add.map(([d, x]) => (old(d) >= 0 ? s.o[n - 1] : x.o * f))),
    h: cut(s.h, add.map(([d, x]) => Math.max(x.c * f, old(d) >= 0 ? s.h[n - 1] : 0, x.h * f))),
    l: cut(s.l, add.map(([d, x]) => Math.min(x.c * f, old(d) >= 0 ? s.l[n - 1] : Infinity, x.l * f))),
    c: cut(s.c, add.map((x) => x[1].c * f)),
    v: cut(s.v, add.map(([d]) => (old(d) >= 0 ? s.v[n - 1] : 0))),
  }
}
