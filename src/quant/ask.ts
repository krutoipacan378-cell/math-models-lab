/** «Спросить модель»: разбор вопроса по шаблонам. Это не языковая модель: числа даёт симулятор, слова заготовлены. */
import { assetById, REGISTRY } from '../lib/assets'
import { bestModel, hName, loadHist, modeOf, money, MODEL_NAME, NoForecast, pc, type SummaryFile } from './data'
import { race, touch, type ModelId } from './engine'
import { forecast } from './useForecast'
import { strength } from './ui'

export type Answer = { lines: string[]; text: string; asset?: string; examples?: boolean }
export const EXAMPLES = ['Вырастет ли биткоин за 2 часа?', 'Какой диапазон у SPY на 5 дней?', 'Дойдёт ли эфир до +1 %?', 'Сколько можно потерять в NVIDIA за день?', 'Что раньше: стоп 1 % или тейк 2 % у золота?']
export const ALIAS: Record<string, string> = { битк: 'btc', битон: 'btc', бтс: 'btc', этер: 'eth', солян: 'sol', рипп: 'xrp', нвид: 'nvda', амд: 'amd', брод: 'avgo', облигац: 'ust', сиэнпи: 'spy', эсэнпи: 'spy', спай: 'spy', биток: 'btc', bitcoin: 'btc', эфир: 'eth', ethereum: 'eth', солан: 'sol', тонкоин: 'ton', toncoin: 'ton', рипл: 'xrp', золот: 'gold', серебр: 'silver', нвиди: 'nvda', nvidia: 'nvda', тесл: 'tsla', tesla: 'tsla', эпл: 'aapl', яблок: 'aapl', apple: 'aapl', майкрософт: 'msft', microsoft: 'msft', амазон: 'amzn', amazon: 'amzn', гугл: 'googl', google: 'googl', мета: 'meta', палантир: 'pltr', пальант: 'pltr', полантир: 'pltr', palantir: 'pltr', кока: 'ko', макдон: 'mcd', спейс: 'spcx', spacex: 'spcx', бродком: 'avgo', нетфликс: 'nflx', netflix: 'nflx', беркш: 'brk', berkshire: 'brk', баффет: 'brk', коинбейс: 'coin', coinbase: 'coin', сипи: 'spy', 's&p': 'spy', снп: 'spy', насдак: 'qqq', nasdaq: 'qqq', казначей: 'ust', трежер: 'ust', джипи: 'jpm' }
const num = (s: string) => parseFloat(s.replace(/\s/g, '').replace(',', '.'))

/** Ноль путей из 1 024 не значит «невозможно». */
const few = (p: number) => (p < 0.005 ? 'меньше 1 %' : p > 0.995 ? 'больше 99 %' : pc(p, 0))

export async function ask(q: string, sel: string, models: { stats: SummaryFile | null }): Promise<Answer> {
  const s = ' ' + q.toLowerCase().replace(/ё/g, 'е').replace(/−/g, '-') + ' '
  const words = s.split(/[^a-zа-я0-9&.]+/), hit = Object.keys(ALIAS).find((k) => s.includes(k)), tick = REGISTRY.find((a) => words.includes(a.id) || words.includes(a.ticker.toLowerCase()))
  const a = assetById(tick?.id ?? (hit ? ALIAS[hit] : sel))!, mode = modeOf(a)
  // срок
  let H = mode.def, bad = ''
  const d = /(\d+)\s*(мин|час|ч\b|дн|ден|день|недел|месяц)/.exec(s), day = /завтра|за день|на день|за сутки|дневн/.test(s), week = /недел/.test(s), month = /месяц/.test(s)
  if (d || day || week || month) {
    const n = d ? +d[1] : 1, u = d?.[2] ?? (day ? 'дн' : week ? 'недел' : 'месяц')
    if (mode.kind === 'crypto') { const m = n * (u.startsWith('мин') ? 1 : u.startsWith('ч') ? 60 : u.startsWith('нед') ? 10080 : u.startsWith('мес') ? 43200 : 1440); if (m !== 120) bad = `Для монет модель считает только ближайшие 2 часа.` }
    else { const k = u.startsWith('нед') ? n * 5 : u.startsWith('мес') ? n * 20 : u.startsWith('мин') || u.startsWith('ч') ? 0 : n; if (mode.horizons.includes(k)) H = k; else bad = `Для этого актива модель считает 1, 5 или 20 торговых дней.` }
  }
  const pct = /([+-]?\s*\d+(?:[.,]\d+)?)\s*%/.exec(s), st = /стоп\D{0,6}(\d+(?:[.,]\d+)?)/.exec(s), tk = /(?:тейк|цел)\D{0,6}(\d+(?:[.,]\d+)?)/.exec(s), lvl = /(?:до|выше|ниже|больше|меньше|уровн\S*|отметк\S*|достиг\S*|будет(?!\s+\d+\s*(?:мин|час|дн|ден|нед|мес)))\s+\$?\s*([+-]?\d[\d\s]*(?:[.,]\d+)?)\s*(%|к\b|k\b|тыс)?/.exec(s)
  const kind = st && tk ? 'race' : lvl ? 'level' : /диапазон|интервал|коридор|где будет|какая цена|какой будет/.test(s) ? 'range' : /потеря|риск|просад|худш|упасть макс|var/.test(s) ? 'risk' : /волатильн|колеба|разброс/.test(s) ? 'vol' : /выраст|рост|вверх|поднимет|лонг|подорожа/.test(s) ? 'up' : /упад|паден|вниз|снизит|шорт|подешев|обвал/.test(s) ? 'down' : /прогноз|шанс|вероятн|что будет|куда/.test(s) ? 'up' : ''
  if (!kind) return { lines: [], text: 'Не понял вопрос. Я умею отвечать про рост и падение, диапазон цены, уровень, риск, стоп и тейк.', examples: true }
  if (bad) {
    const go = kind === 'level' && lvl![2] !== '%' && !pct ? num(lvl![1]) * (lvl![2] ? 1000 : 1) : 0, h = go ? await loadHist(a.id).catch(() => null) : null
    return { lines: [], text: bad + (h ? ` Сейчас ${a.name} стоит ${money(h.price)} $, до ${money(go)} $ нужно ${go > h.price ? 'вырасти' : 'упасть'} на ${pc(Math.abs(go / h.price - 1), 0)}.` : ''), asset: a.id }
  }
  const model: ModelId = bestModel(models.stats?.assets[a.id], H)
  try {
    const h = await loadHist(a.id), f = await forecast(h, { model, H, N: 1024 }), N = 1024, S = h.c[h.c.length - 1], t = hName(mode, H), at = (x: number) => money(S * Math.exp(x))
    const sd = Math.sqrt(f.vol.reduce((x, v) => x + v * v, 0))
    const lines = [`S₀ = ${money(S)}`, `σ̂ = ${pc(sd, 2)} за ${t}`, `N = ${N.toLocaleString('ru-RU')} путей, ${MODEL_NAME[model]}`], frac = (k: number) => `${k}/${N} = ${(k / N).toFixed(3).replace('.', ',')}`, who = `${a.name}, ${t}.`
    if (kind === 'up' || kind === 'down') { const k = kind === 'up' ? f.sum.up : N - f.sum.up; return { asset: a.id, lines: [...lines, `P(${kind === 'up' ? '↑' : '↓'}) = ${frac(k)}`], text: `${who} ${kind === 'up' ? 'Рост' : 'Падение'} с вероятностью ${pc(k / N, 0)}. ${strength(k / N)}` } }
    if (kind === 'range') return { asset: a.id, lines: [...lines, `q₁₀ = ${at(f.sum.q[1])}`, `q₉₀ = ${at(f.sum.q[5])}`], text: `${who} С вероятностью 80 % цена окажется между ${at(f.sum.q[1])} и ${at(f.sum.q[5])}, середина ${at(f.sum.q[3])}.` }
    if (kind === 'risk') { const k = Math.floor(N * 0.05), v = Math.expm1(f.hist[k]); let tail = 0; for (let i = 0; i < k; i++) tail += Math.expm1(f.hist[i]) / k; return { asset: a.id, lines: [...lines, `q₀₅ = ${pc(v, 2)}`, `E[r | r < q₀₅] = ${pc(tail, 2)}`], text: `${who} В худших 5 % путей потеря больше ${pc(Math.abs(v), 1)}, в среднем среди них ${pc(Math.abs(tail), 1)}.` } }
    if (kind === 'vol') return { asset: a.id, lines: [...lines, `σ̂ за шаг = ${pc(f.vol[0], 3)}`], text: `${who} Обычный ход в любую сторону около ${pc(sd * 0.6745, 2)}: половина путей останется внутри, половина выйдет за него.` }
    if (kind === 'race') { const s1 = num(st![1]) / 100, t1 = num(tk![1]) / 100, side = /шорт/.test(s) ? -1 : 1, r = race(f.paths, H, side, s1, t1, 2 * mode.taker, f.vol); return { asset: a.id, lines: [...lines, `P(стоп) = ${frac(Math.round(r.stop * N))}`, `P(тейк) = ${frac(Math.round(r.take * N))}`, `E = ${pc(r.ev, 3)} после комиссии`], text: `${who} ${side > 0 ? 'Лонг' : 'Шорт'}: стоп первым в ${pc(r.stop, 0)} путей, тейк в ${pc(r.take, 0)}, ни одного за срок в ${pc(r.none, 0)}.` } }
    let L = num(lvl![1]); const isPct = lvl![2] === '%' || !!pct
    if (lvl![2] && lvl![2] !== '%') L *= 1000
    const target = isPct ? S * (1 + (num(pct ? pct[1] : lvl![1]) / 100) * (/упад|ниже|вниз/.test(s) && !/-/.test(pct?.[1] ?? '') ? -1 : 1)) : L
    if (!(target > S * 0.2 && target < S * 5)) return { asset: a.id, lines: lines.slice(0, 1), text: `Уровень ${money(target)} слишком далеко от нынешней цены ${money(S)}. Проверьте число.` }
    const k = touch(f.paths, H, Math.log(target / S), f.vol); let e = 0; for (const x of f.hist) if (target >= S ? x >= Math.log(target / S) : x <= Math.log(target / S)) e++
    return { asset: a.id, lines: [...lines, `P(касание ${money(target)}) = ${frac(k)}`, `P(${target >= S ? 'выше' : 'ниже'} в конце) = ${frac(e)}`], text: `${who} До ${money(target)} цена дотронется с вероятностью ${few(k / N)}, а закончит срок ${target >= S ? 'выше' : 'ниже'} этой отметки с вероятностью ${few(e / N)}.` }
  } catch (e) { return { lines: [], text: `${a.name}. ${e instanceof NoForecast ? e.message : 'Источник цен сейчас недоступен.'}`, asset: a.id } }
}
