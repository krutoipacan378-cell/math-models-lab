import { DEFAULT_EVENT, DEFAULT_SOURCE_WEIGHT, EVENTS, HINT_CONFIDENCE, IRRELEVANT_SOURCE, IRRELEVANT_TITLE, NOT_IN_TITLE, SOURCES, STRENGTH_GAMMA, type EventRule } from './newsWeights'

/** Результат модели для одной новости (кэшируется в IndexedDB). */
export type AIResult = { ru: string; probs: { positive: number; negative: number; neutral: number } }
export type Scored = { dir: -1 | 0 | 1; conf: number; event: EventRule; srcW: number; inTitle: boolean; strength: number; why: string; quote: string | null }

/** Стабильный id новости: хэш заголовка + адреса. */
export function newsId(title: string, url = '') {
  let h = 2166136261
  for (const ch of title + '|' + url) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return 'n' + (h >>> 0).toString(36)
}

const relCache = new Map<string, boolean>()
export const isRelevant = (title: string, source: string) => {
  const k = source + '|' + title
  let r = relCache.get(k)
  if (r === undefined) { r = !IRRELEVANT_TITLE.test(title) && !IRRELEVANT_SOURCE.test(source); relCache.set(k, r) }
  return r
}
export const eventOf = (title: string) => EVENTS.filter((e) => e.re.test(title)).sort((a, b) => b.w - a.w)[0] ?? DEFAULT_EVENT
export const sourceWeight = (source: string) => SOURCES.find(([k]) => source.toLowerCase().includes(k))?.[1] ?? DEFAULT_SOURCE_WEIGHT

/** Прямая цитата эксперта из заголовка: «…» / "…" или «X says / warns …». */
export function quoteOf(title: string): string | null {
  const q = title.match(/[“"«]([^”"»]{12,})[”"»]/)
  if (q) return q[1]
  const s = title.match(/^(.{0,60}?\b([Aa]nalysts?|CEO|CFO|[Ss]trategists?|[Ee]conomists?|[Cc]hair(?:man)?|[Ff]ounder|[Ii]nvestors?|[Ee]xperts?|[A-Z][a-z]+ [A-Z][a-z]+))\s+([Ss]ays?|[Ww]arns?|[Ee]xpects?|[Pp]redicts?|[Ss]ees|[Cc]alls?)\b(.+)$/)
  return s ? `${s[1]} ${s[3]}${s[4]}`.trim() : null
}

/** Направление, уверенность и сила 1–10 из вероятностей FinBERT и весов-эвристик. */
export function score(title: string, source: string, ai: AIResult, kw: RegExp): Scored {
  const { positive: P, negative: N, neutral: U } = ai.probs
  const event = eventOf(title), srcW = sourceWeight(source), inTitle = kw.test(title)
  let dir: -1 | 0 | 1 = P > N && P > U ? 1 : N > P && N > U ? -1 : 0
  let conf = Math.max(P, N, U)
  if (event.dir !== 0) {
    const hintP = event.dir > 0 ? P : N, oppP = event.dir > 0 ? N : P
    if (dir === 0 || (dir !== event.dir && oppP < 0.7)) { dir = event.dir; conf = Math.max(HINT_CONFIDENCE, hintP + U * 0.5) }
  }
  const raw = conf * event.w * srcW * (inTitle ? 1 : NOT_IN_TITLE)
  const strength = Math.max(1, Math.min(10, Math.round(1 + 9 * raw ** STRENGTH_GAMMA)))
  const why = `${event.label} (вес ${event.w}); источник ${source || '—'} (вес ${srcW}); ${inTitle ? 'актив в заголовке' : `актив не в заголовке (×${NOT_IN_TITLE})`}; FinBERT: ${(P * 100).toFixed(0)}% позитив / ${(N * 100).toFixed(0)}% негатив / ${(U * 100).toFixed(0)}% нейтрально`
  return { dir, conf, event, srcW, inTitle, strength, why, quote: quoteOf(title) }
}

/** Взвешенный фон: Σ(dir·сила) / Σ сила, от −1 до 1. */
export function background(list: Scored[]) {
  let num = 0, den = 0, pos = 0, neu = 0, neg = 0
  for (const s of list) { num += s.dir * s.strength; den += s.strength; if (s.dir > 0) pos++; else if (s.dir < 0) neg++; else neu++ }
  return { value: den ? num / den : 0, pos, neu, neg }
}
