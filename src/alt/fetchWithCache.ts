/**
 * fetchWithCache(url, ttl): ответ API кэшируется в localStorage на ttl мс, чтобы не дёргать источник при каждом открытии.
 * Любые ошибки localStorage (приватный режим, переполнение) глушатся — тогда просто идём в сеть.
 * Если сеть упала, а в кэше есть устаревшая копия, она возвращается с пометкой stale (это реальные данные, но старые —
 * экран обязан это показать). Если копии нет — бросается ошибка, экран пишет «Источник недоступен».
 */
export type Cached<T> = { data: T; fetchedAt: number; fromCache: boolean; stale: boolean; staleReason?: string }

const PREFIX = 'alt:cache:'
const inflight = new Map<string, Promise<Cached<unknown>>>()

function readCache<T>(key: string): { t: number; data: T } | null {
  try { const raw = localStorage.getItem(PREFIX + key); return raw ? JSON.parse(raw) : null } catch { return null }
}
function writeCache(key: string, data: unknown, t: number) {
  const value = JSON.stringify({ t, data })
  try { localStorage.setItem(PREFIX + key, value); return } catch { /* переполнение — чистим свои старые записи */ }
  try {
    const own: { k: string; t: number }[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) { try { own.push({ k, t: JSON.parse(localStorage.getItem(k) || '{}').t ?? 0 }) } catch { own.push({ k, t: 0 }) } }
    }
    own.sort((a, b) => a.t - b.t).forEach((x) => localStorage.removeItem(x.k))
    localStorage.setItem(PREFIX + key, value)
  } catch { /* не влезло — работаем без кэша */ }
}

export type FetchOpts = {
  init?: RequestInit; as?: 'json' | 'text'; cacheKey?: string; timeoutMs?: number; force?: boolean
  /** проверка ответа до записи в кэш: вернуть текст ошибки, если ответ негодный (напр. сообщение о лимите вместо JSON) */
  validate?: (data: unknown) => string | null
  /** сжать ответ до записи в кэш (напр. RSS-XML → короткий список заголовков), чтобы не забивать localStorage */
  shrink?: (data: unknown) => unknown
}

export async function fetchWithCache<T = unknown>(url: string, ttlMs: number, opts: FetchOpts = {}): Promise<Cached<T>> {
  const key = opts.cacheKey ?? url
  const hit = readCache<T>(key)
  if (!opts.force && hit && Date.now() - hit.t < ttlMs) return { data: hit.data, fetchedAt: hit.t, fromCache: true, stale: false }
  if (!opts.force && inflight.has(key)) return inflight.get(key) as Promise<Cached<T>>
  const p = (async (): Promise<Cached<T>> => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 20000)
    try {
      const r = await fetch(url, { ...opts.init, ...(opts.force ? { cache: 'no-cache' as const } : {}), signal: ctl.signal })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      let data = (opts.as === 'text' ? await r.text() : await r.json()) as T
      const bad = opts.validate?.(data)
      if (bad) throw new Error(bad)
      if (opts.shrink) data = opts.shrink(data) as T
      const t = Date.now()
      writeCache(key, data, t)
      return { data, fetchedAt: t, fromCache: false, stale: false }
    } catch (e) {
      const reason = (e as Error).name === 'AbortError' ? 'таймаут' : (e as Error).message || 'сеть'
      if (hit) return { data: hit.data, fetchedAt: hit.t, fromCache: true, stale: true, staleReason: reason }
      throw new Error(reason)
    } finally { clearTimeout(timer); inflight.delete(key) }
  })()
  inflight.set(key, p)
  return p
}
