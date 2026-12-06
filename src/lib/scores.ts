/**
 * Сводная оценка актива: 5 блоков по шкале −2…+2 и итог 0–100.
 * Правила намеренно простые и прозрачные — каждая оценка сопровождается строкой «почему».
 * Это описание фактов из данных, а не инвестиционная рекомендация.
 */
export type ScoreBlock = { key: 'trend' | 'mom' | 'risk' | 'val' | 'news'; title: string; info: string; score: number | null; why: string }
export type ScoreInput = {
  price: number; sma50: number; sma200: number; rsi: number; macd: number; macdSig: number; rs3m: number; benchName: string
  vol: number; ddFromHigh: number; var95: number
  group: string
  valuation?: { rel: { name: string; ratio: number }[]; upside?: number; nAnalysts?: number } | null
  crypto?: { funding?: number; fng?: number; fngLabel?: string } | null
  news?: { value: number; n: number } | null
}
const clamp = (x: number, a = -2, b = 2) => Math.max(a, Math.min(b, x))
const p1 = (x: number) => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%'
const p0 = (x: number) => (x * 100).toFixed(0) + '%'

export function computeScores(x: ScoreInput) {
  const blocks: ScoreBlock[] = []
  // Тренд
  {
    const ok = [x.sma50, x.sma200].every(Number.isFinite)
    if (!ok) blocks.push({ key: 'trend', title: 'Тренд', info: 'scTrend', score: null, why: 'мало истории для SMA200' })
    else {
      const s = (x.price > x.sma200 ? 1 : -1) + (x.price > x.sma50 ? 0.5 : -0.5) + (x.sma50 > x.sma200 ? 0.5 : -0.5)
      const why = `цена ${x.price > x.sma200 ? 'выше' : 'ниже'} SMA200 (${p1(x.price / x.sma200 - 1)}), ${x.price > x.sma50 ? 'выше' : 'ниже'} SMA50; SMA50 ${x.sma50 > x.sma200 ? 'выше' : 'ниже'} SMA200`
      blocks.push({ key: 'trend', title: 'Тренд', info: 'scTrend', score: s, why })
    }
  }
  // Импульс
  {
    let s = 0; const parts: string[] = []
    if (Number.isFinite(x.rsi)) {
      s += x.rsi > 75 ? 0 : x.rsi > 55 ? 0.7 : x.rsi >= 45 ? 0 : -0.6
      parts.push(`RSI ${x.rsi.toFixed(0)}${x.rsi > 70 ? ' (перекуплен)' : x.rsi < 30 ? ' (перепродан)' : ''}`)
    }
    if (Number.isFinite(x.macd) && Number.isFinite(x.macdSig)) { s += x.macd > x.macdSig ? 0.6 : -0.6; parts.push(`MACD ${x.macd > x.macdSig ? 'выше' : 'ниже'} сигнальной`) }
    if (Number.isFinite(x.rs3m)) { s += clamp(x.rs3m * 7, -0.7, 0.7); parts.push(`${x.rs3m >= 0 ? 'сильнее' : 'слабее'} ${x.benchName} за 3 мес. на ${p0(Math.abs(x.rs3m))}`) }
    blocks.push({ key: 'mom', title: 'Импульс', info: 'scMom', score: parts.length ? clamp(s) : null, why: parts.join(', ') || 'нет данных' })
  }
  // Риск (+ — спокойно, − — рискованно)
  {
    const v = x.vol < 0.15 ? 1 : x.vol < 0.25 ? 0.5 : x.vol < 0.4 ? 0 : x.vol < 0.6 ? -0.5 : -1
    const d = x.ddFromHigh > -0.05 ? 0.5 : x.ddFromHigh > -0.15 ? 0.2 : x.ddFromHigh > -0.3 ? -0.2 : -0.5
    const r = x.var95 < 0.015 ? 0.5 : x.var95 < 0.03 ? 0 : x.var95 < 0.05 ? -0.3 : -0.5
    blocks.push({ key: 'risk', title: 'Риск', info: 'scRisk', score: clamp(v + d + r), why: `волатильность ${p0(x.vol)} годовых, ${(x.ddFromHigh * 100).toFixed(0)}% от 52-нед. максимума, VaR95 ${(x.var95 * 100).toFixed(1)}% в день` })
  }
  // Оценка
  if (x.valuation) {
    const rel = x.valuation.rel.filter((r) => Number.isFinite(r.ratio) && r.ratio > 0)
    let s = 0; const parts: string[] = []
    if (rel.length) {
      const m = rel.reduce((a, r) => a + -clamp(Math.log(r.ratio) * 2, -1, 1), 0) / rel.length
      s += m * 1.2
      const avg = Math.exp(rel.reduce((a, r) => a + Math.log(r.ratio), 0) / rel.length)
      parts.push(`мультипликаторы в среднем ${avg >= 1 ? 'на ' + p0(avg - 1) + ' выше' : 'на ' + p0(1 - avg) + ' ниже'} медианы сектора`)
    }
    if (Number.isFinite(x.valuation.upside ?? NaN)) { s += clamp(x.valuation.upside! / 0.2, -1, 1) * 0.8; parts.push(`до средней цели аналитиков ${p1(x.valuation.upside!)}`) }
    blocks.push({ key: 'val', title: 'Оценка', info: 'scVal', score: parts.length ? clamp(s) : null, why: parts.join('; ') || 'нет фундаментальных данных' })
  } else if (x.crypto) {
    let s = 0; const parts: string[] = []
    const f = x.crypto.funding
    if (f !== undefined && Number.isFinite(f)) { s += f > 0.0005 ? -1 : f > 0.0002 ? -0.5 : f < 0 ? 0.5 : 0; parts.push(`funding ${(f * 100).toFixed(4)}% за 8 ч${f > 0.0005 ? ' (перегрев лонгов)' : f < 0 ? ' (перевес шортов)' : ' (нейтрально)'}`) }
    const g = x.crypto.fng
    if (g !== undefined && Number.isFinite(g)) { s += g > 75 ? -1 : g > 55 ? -0.4 : g < 25 ? 1 : g < 45 ? 0.4 : 0; parts.push(`индекс страха/жадности ${g} (${x.crypto.fngLabel ?? ''})`) }
    blocks.push({ key: 'val', title: 'Оценка', info: 'scVal', score: parts.length ? clamp(s) : null, why: parts.join(', ') || 'нет данных о фьючерсах и настроениях' })
  } else blocks.push({ key: 'val', title: 'Оценка', info: 'scVal', score: null, why: 'для индексов, сырья и облигаций мультипликаторы не считаются' })
  // Новости
  if (x.news && x.news.n > 0) {
    const s = clamp(x.news.value * 2 * Math.min(1, x.news.n / 3))
    blocks.push({ key: 'news', title: 'Новостной фон', info: 'scNews', score: s, why: `${x.news.n} оценённых новостей, фон ${x.news.value >= 0 ? '+' : ''}${x.news.value.toFixed(2)} (${x.news.value > 0.2 ? 'позитивный' : x.news.value < -0.2 ? 'негативный' : 'нейтральный'})` })
  } else blocks.push({ key: 'news', title: 'Новостной фон', info: 'scNews', score: null, why: 'свежих оценённых новостей пока нет' })

  const have = blocks.filter((b) => b.score !== null)
  const total = have.length ? Math.round(50 + (have.reduce((a, b) => a + b.score!, 0) / have.length) * 25) : NaN
  // 2–3 предложения: самые выраженные блоки
  const word = (b: ScoreBlock) => {
    const s = b.score!
    if (b.key === 'trend') return s >= 1 ? 'Восходящий тренд' : s <= -1 ? 'Нисходящий тренд' : 'Тренд не выражен'
    if (b.key === 'mom') return s >= 0.8 ? 'импульс положительный' : s <= -0.8 ? 'импульс отрицательный' : 'импульс нейтральный'
    if (b.key === 'risk') return s >= 0.8 ? 'риск низкий' : s <= -0.8 ? 'риск высокий' : 'риск умеренный'
    if (b.key === 'val') return s >= 0.8 ? (x.crypto ? 'рынок скорее в страхе, чем в перегреве' : 'оценка ниже аналогов') : s <= -0.8 ? (x.crypto ? 'есть признаки перегрева' : 'оценка выше аналогов') : 'оценка около средней'
    return s >= 0.8 ? 'новостной фон позитивный' : s <= -0.8 ? 'новостной фон негативный' : 'новостной фон смешанный'
  }
  const sorted = have.slice().sort((a, b) => Math.abs(b.score!) - Math.abs(a.score!)).slice(0, 3)
  const text = sorted.map((b, i) => { const w = word(b); return (i === 0 ? w[0].toUpperCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1)) + ': ' + b.why + '.' }).join(' ')
  return { blocks, total, text }
}
