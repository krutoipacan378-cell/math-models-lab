/** Инструменты помощника: числа считает сайт, слова поверх них пишет ИИ. Без ИИ показывается готовый текст. */
import { assetById, REGISTRY, type RegistryAsset } from '../lib/assets'
import { loadSeries } from '../lib/marketData'
import { NEWS_TARGETS } from '../lib/news'
import { MODELS, modelById } from '../models/registry'
import { LESSONS } from '../models/path'
import { corr, onDates, riskRow } from '../pages/riskcalc'
import { setTheme } from '../hooks/useTheme'
import { ALIAS, ask } from '../quant/ask'
import { bestModel, hName, loadHist, MODEL_NAME, modeOf, money, NoForecast, pc, quantFile, setAsset, spc, when, type SummaryFile } from '../quant/data'
import { hstat, strength } from '../quant/ui'
import { forecast } from '../quant/useForecast'
import type { Quote } from '../shell/quotes'

export type Tool = 'forecast' | 'fix' | 'risk' | 'compare' | 'news' | 'market' | 'check' | 'explain' | 'open' | 'trade' | 'here' | 'theme' | 'help' | 'chat'
export type Call = { tool: Tool; assets: string[]; topic?: string; href?: string; q: string }
export type Link = { label: string; href: string; asset?: string; out?: boolean }
/** facts: только из них ИИ берёт числа. text: ответ, если ИИ не включён. */
export type Result = { facts: string[]; text: string; links: Link[]; strict: boolean; go?: Link }
export type Where = { route: string; asset: string; quotes: Record<string, Quote> }

const PAGES: [RegExp, string, string, string][] = [
  [/прогноз/, '#/forecast', 'Прогноз', 'веер возможных путей цены, вероятность вверх и вниз, стоп и тейк, что поправил ИИ'],
  [/проверк/, '#/check', 'Проверка', 'как модели справлялись на прошлом: угаданное направление, попадание в интервал, сигналы из учебников, советы инвесторов'],
  [/терминал|aladdin|аладдин/, '#/terminal', 'Терминал', 'карта связей активов, таблица риска, портфель и бэктест'],
  [/анализ/, '#/analyze', 'Анализ', 'разбор одного актива: новости, график, оценка, вход, тейк и стоп по правилу'],
  [/alt|альтернатив|суда|корабл|рейс|событи/, '#/alt', 'Alt Data', 'новости рынка, суда, рейсы, события, сделки инсайдеров'],
  [/с нуля|курс|уч[аи]т|обучен|путь|урок/, '#/path', 'С нуля до кванта', '34 шага: идея, формула и применение каждой модели'],
  [/как это работает|ergodic-1/, '#/how', 'Как это работает', 'как нейросеть Ergodic-1 строит пути'],
  [/студи|ролик|видео/, '#/studio', 'Студия роликов', 'запись вертикального видео из настоящих данных'],
  [/модел/, '#/models', 'Модели', 'каталог всех моделей'],
  [/главн|лаборатор|обзор|домой/, '#/', 'Лаборатория', 'обзор рынка, главный прогноз и список моделей'],
]
const TERMS: [RegExp, string, string][] = [
  [/волатильн/, 'Волатильность', 'Насколько сильно цена гуляет. Это размах, а не направление: актив с высокой волатильностью может и резко вырасти, и резко упасть.'],
  [/просадк/, 'Просадка', 'Падение от прошлого максимума до нынешней цены. Показывает, сколько пришлось бы перетерпеть тому, кто купил на пике.'],
  [/интервал|диапазон|коридор/, 'Интервал 80 %', 'Полоса, в которой цена должна оказаться в 80 случаях из 100. Если модель честная, примерно 20 раз из 100 цена выходит за края.'],
  [/брайер/, 'Ошибка Брайера', 'Средний квадрат разницы между названной вероятностью и тем, что случилось. У монетки 0,25, чем меньше, тем лучше.'],
  [/правдоподоб/, 'Правдоподобие', 'Насколько плотно модель поставила на то, что случилось на самом деле. Чем больше, тем точнее прогноз по всей форме, а не только по направлению.'],
  [/корреляц/, 'Корреляция', 'Насколько два актива ходят вместе. Около 1: почти одинаково. Около 0: сами по себе. Ниже 0: чаще в разные стороны.'],
  [/\bбет[аыу]\b|бета/, 'Бета', 'На сколько процентов обычно движется актив, когда рынок сдвинулся на один процент.'],
  [/стоп|тейк/, 'Стоп и тейк', 'Стоп закрывает сделку при заданном убытке, тейк при заданной прибыли. Близкий тейк срабатывает чаще, но это не делает сделку выгодной: убытки выходят крупнее.'],
  [/комисси|издерж/, 'Комиссия', 'Плата за вход и за выход. На коротком сроке она часто больше среднего хода цены, поэтому частая торговля проигрывает.'],
  [/плеч/, 'Плечо', 'Торговля на заёмные деньги. Умножает и прибыль, и убыток, поэтому небольшое движение против вас может обнулить счёт.'],
  [/корректор|поправк/, 'ИИ-корректор', 'Маленькая нейросеть, которая смотрит на волатильность, время суток и последние промахи GARCH и правит ширину веера. Направление она не меняет.'],
  [/монте.?карло|симуляц/, 'Метод Монте-Карло', 'Вместо одной формулы компьютер тысячи раз разыгрывает будущее случайными шагами и считает, как часто получился каждый исход. На этом построен весь прогноз сайта.'],
  [/garch|гарч/, 'GARCH', 'Модель, в которой размер завтрашнего движения зависит от сегодняшнего: бурные дни идут группами. Направление она не предсказывает.'],
  [/бутстр[аэ]п/, 'Бутстрап', 'Берём куски настоящих прошлых движений и склеиваем их в новые пути. Хвосты получаются как в жизни, но чего не было в истории, того модель не покажет.'],
  [/\bvar\b|вар\b|стоимость под риском/, 'VaR', 'Убыток, который в 95 днях из 100 не будет превышен. Про худшие пять дней он говорит только то, что будет больнее.'],
  [/шарп/, 'Коэффициент Шарпа', 'Доходность на единицу риска. Позволяет сравнить спокойный и бешеный актив на равных.'],
]
const OTHER = /газпром|сбер|роснефт|лукойл|яндекс|втб|новатэк|доллар|рубл|евро|юан|нефт|догик|doge|dogecoin|bnb|cardano|intel|интел|alibaba|алибаб|uber|disney|дисне/
const low = (s: string) => ' ' + s.toLowerCase().replace(/ё/g, 'е') + ' '
/** Все активы вопроса в порядке упоминания. */
export function assetsIn(q: string): string[] {
  const s = low(q), at = new Map<string, number>(), put = (id: string, i: number) => { if (i >= 0 && (!at.has(id) || at.get(id)! > i)) at.set(id, i) }
  for (const k in ALIAS) { put(ALIAS[k], s.search(new RegExp('(?<![a-zа-я0-9])' + k))) }
  for (const a of REGISTRY) for (const w of [a.id, a.ticker.toLowerCase()]) { const m = new RegExp(`(?<![a-zа-я0-9])${w.replace(/[^a-z0-9]/g, '.')}(?![a-z0-9])`).exec(s); if (m) put(a.id, m.index) }
  return [...at].sort((a, b) => a[1] - b[1]).map((x) => x[0])
}
const findModel = (s: string) => { const w = s.split(/[^a-zа-я0-9π]+/).filter((x) => x.length > 3); return MODELS.map((m) => { const n = low(m.name); return { m, k: w.filter((x) => n.includes(x.slice(0, Math.max(4, x.length - 2)))).length } }).sort((a, b) => b.k - a.k).find((x) => x.k > 0)?.m }

/** Разбор по словам. null: вопрос непонятен, решает ИИ. prev: прошлый вызов, чтобы работало «а эфир?». */
export function route(q: string, prev?: Call): Call | null {
  const s = low(q), assets = assetsIn(q), c = (tool: Tool, x: Partial<Call> = {}): Call => ({ tool, assets, q, ...x }), has = (r: RegExp) => r.test(s)
  if (has(/светл\S* тем|темн\S* тем|ночн\S* режим/)) return c('theme', { topic: has(/светл/) ? 'light' : 'dark' })
  if (has(/^\s*(открой|покажи раздел|перейди|зайди|включи раздел|запусти)/)) { const p = PAGES.find(([r]) => r.test(s)); if (p) return c('open', { href: p[1] }); const m = findModel(s); if (m) return c('open', { href: '#/m/' + m.id }); if (assets.length) return c('open', { href: '#/forecast' }) }
  if (has(/что (ты )?(умеешь|можешь)|помощь|help|команды/)) return c('help')
  if (has(/поправ|корректор|что .{0,12}(ии|нейросет).{0,12}(сдела|измен|помен)|почему .{0,20}(сжал|сузил|расшир|растян)/) && !has(/что такое/)) return c('fix')
  if (has(/что такое|как работает|как устроен|объясни|расскажи (про|о|об)|что значит|что означает|зачем нуж/)) { if (has(/эт(у|а|от) (страниц|раздел|экран)|что тут|что здесь/)) return c('here'); return c('explain', { topic: s.replace(/.*?(что такое|как работает|как устроен\S*|объясни( мне)?|расскажи (про|об|о)|что значит|что означает|зачем нужн\S*)/, '').trim() }) }
  if (has(/на эт(ой|ом) (страниц|экран|раздел)|что (я )?(тут|здесь)|где я/)) return c('here')
  if (has(/новост|что случилось|почему .{0,30}(упал|вырос|просел|растет|падает|летит|рух)|чего .{0,20}(упал|просел|вырос)/) ) return c('news')
  if (assets.length >= 2 && !has(/%/)) return c('compare')
  if (has(/вери(ть|шь)|довер|точност|точная|угадыва|ошиба|проверял|работает ли/)) return c('check')
  if (has(/стоп\D{0,6}\d/) && has(/(тейк|цел)\D{0,6}\d/)) return c('forecast')
  if (has(/лонг|шорт|куда встать|точк\S* вход|открыть сделк|(куп|прода)\S*|брать|взять/)) return c('trade')
  if (has(/страш|опасн|держать|просад|риск|худш/) && !has(/за день|завтра|недел|за \d/)) return c('risk')
  if (!assets.length && has(/рынок|рынк|происходит|в целом|обстановк|как дела у|что сейчас/)) return c('market')
  if (has(/выраст|рост|упад|вверх|вниз|подним|подорожа|подешев|дойдет|дотронет|диапазон|интервал|прогноз|будет|завтра|потеря|волатильн|колеба|шанс|вероятн/)) return c('forecast')
  const t = TERMS.find(([r]) => r.test(s)); if (t && s.trim().split(/\s+/).length <= 4) return c('explain', { topic: s.trim() })
  if (assets.length && s.trim().split(/\s+/).length <= 3) return prev && prev.tool !== 'chat' && prev.tool !== 'help' && /^\s*(а|и|теперь)\s/.test(s) ? { ...prev, assets, q } : c('forecast')
  return null
}

/** Подсказка ИИ, какой инструмент взять, если разбор по словам не справился. */
export const PICK = `Выбери инструмент для вопроса пользователя. Ответь одной строкой JSON и ничем больше.
forecast: куда пойдёт цена, вероятность, диапазон
fix: что ИИ поправил в прогнозе Монте-Карло
risk: страшно ли держать, сколько можно потерять
compare: сравнить два актива
news: новости, почему упало или выросло
market: что на рынке в целом
check: насколько точна модель, можно ли ей верить
trade: просит сделку, вход, купить или продать
explain: объяснить термин или модель, topic обязателен
here: что на открытой странице
chat: приветствие, благодарность, разговор не о рынке
Активы: ${REGISTRY.map((a) => a.id).join(' ')}
Примеры:
опасно ли держать яблоко? {"tool":"risk","asset":"aapl"}
нвидиа или амд? {"tool":"compare","asset":"nvda","b":"amd"}
чего рипл такой вялый? {"tool":"news","asset":"xrp"}
а как эта гарч считает {"tool":"explain","topic":"garch"}
привет {"tool":"chat"}`
const TOOLS = ['forecast', 'fix', 'risk', 'compare', 'news', 'market', 'check', 'trade', 'explain', 'here', 'chat']
export function parsePick(t: string, q: string): Call {
  try { const j = JSON.parse(/\{[^}]*\}/.exec(t)![0]) as Record<string, string>, mine = assetsIn(q), a = mine.length ? mine : [j.asset, j.b].filter((x) => x && assetById(x)); return { tool: (TOOLS.includes(j.tool) ? j.tool : 'chat') as Tool, assets: a, topic: j.topic, q } } catch { return { tool: 'chat', assets: assetsIn(q), q } }
}

const P = (x: number, d = 1) => pc(Math.abs(x), d), year = async (ids: string[]) => { const spy = (await loadSeries('spy'))!, dates = spy.t.slice(-253), ref = onDates(spy, dates), out = []; for (const id of ids) { const s = await loadSeries(id); out.push({ id, r: s ? riskRow(id, s, dates, ref) : null, d: s ? onDates(s, dates) : null }) } return out }
const stats = () => quantFile<SummaryFile>('summary.json').catch(() => null)
const toFc = (a: RegistryAsset): Link => ({ label: `Прогноз: ${a.name}`, href: '#/forecast', asset: a.id })
type Head = { title: string; url: string; source: string; time: string }

export async function exec(c: Call, w: Where): Promise<Result> {
  if (!c.assets.length && ['forecast', 'risk', 'news', 'trade', 'check', 'fix'].includes(c.tool) && OTHER.test(low(c.q))) { const t = `Этого актива на сайте нет. Есть ${REGISTRY.length}: монеты, крупные акции США, золото, серебро, индексы и облигации.`; return { facts: [t], text: t, links: [], strict: true } }
  const a = assetById(c.assets[0] ?? w.asset) ?? REGISTRY[0], mode = modeOf(a), no = (text: string, links: Link[] = []): Result => ({ facts: [text], text, links, strict: true })
  try {
    if (c.tool === 'theme') { setTheme(c.topic === 'light' ? 'light' : 'dark'); return no(c.topic === 'light' ? 'Включил светлую тему.' : 'Включил тёмную тему.') }
    if (c.tool === 'open') { const p = PAGES.find((x) => x[1] === c.href), m = c.href?.startsWith('#/m/') ? modelById(c.href.slice(4)) : undefined, go: Link = { label: p?.[2] ?? m?.name ?? '', href: c.href!, asset: c.assets[0] }; return { ...no(`Открыл: ${go.label}${c.assets[0] ? `, ${a.name}` : ''}.`), go } }
    if (c.tool === 'help') return no('Спроси про цену, риск, новости или термин. Ещё я открываю разделы и сравниваю активы. Примеры: «что с эфиром», «страшно держать теслу?», «золото или биткоин», «что поправил ИИ», «что такое просадка», «открой терминал».')
    if (c.tool === 'chat') return { facts: [], text: 'Я лучше отвечаю про рынок. Спроси про актив, риск, новости или термин. Чтобы говорить свободно, включи ИИ кнопкой сверху.', links: [], strict: false }
    if (c.tool === 'here') {
      const id = w.route.startsWith('m/') ? w.route.slice(2).split(/[?/]/)[0] : '', m = id ? modelById(id) : undefined, l = m && LESSONS.find((x) => x.id === id)
      if (m) return { facts: [`Открыта модель «${m.name}».`, m.summary, l?.idea ?? m.explanation.what, `Что смотреть на графике: ${m.explanation.watch}`, `Где применяется: ${l?.use ?? m.explanation.applications}`], text: `${m.name}. ${l?.idea ?? m.summary} ${l ? 'Зачем: ' + l.use : ''}`, links: [], strict: true }
      const p = [...PAGES].sort((x, y) => y[1].length - x[1].length).find((x) => w.route.split('/')[0] === x[1].slice(2)) ?? PAGES[PAGES.length - 1]
      return no(`Это раздел «${p[2]}»: ${p[3]}.${/forecast|check|^$/.test(w.route.split('/')[0]) ? ` Выбран актив: ${assetById(w.asset)?.name}.` : ''}`)
    }
    if (c.tool === 'explain') {
      const s = low(c.topic || c.q), t = TERMS.find(([r]) => r.test(s)), m = findModel(s), l = m && LESSONS.find((x) => x.id === m.id)
      if (!t && !m) return { facts: [], text: 'Такого термина у меня нет. Попробуй: волатильность, просадка, GARCH, интервал, корреляция, плечо.', links: [], strict: false }
      const use = m && (!t || m.id === 'garch' || low(m.name).includes(t[1].toLowerCase().slice(0, 6))) ? m : undefined, facts = [t ? `${t[1]}: ${t[2]}` : '', use ? `Модель «${use.name}»: ${l?.idea ?? use.summary}` : '', use && l ? `Применение: ${l.use}` : ''].filter(Boolean)
      return { facts, text: t ? `${t[1]}. ${t[2]}` : facts.join(' '), links: use ? [{ label: `Модель: ${use.name}`, href: '#/m/' + use.id }] : [], strict: false }
    }
    if (c.tool === 'market') {
      const q = REGISTRY.flatMap((x) => (w.quotes[x.id] ? [{ x, q: w.quotes[x.id] }] : [])).sort((p, r) => r.q.ch - p.q.ch); if (!q.length) return no('Котировки сейчас недоступны.')
      const one = (v: (typeof q)[number]) => `${v.x.name} ${spc(v.q.ch)}`, up = q.filter((v) => v.q.ch > 0).length, btc = q.find((v) => v.x.id === 'btc'), spy = q.find((v) => v.x.id === 'spy')
      const facts = [`За день выросли ${up} из ${q.length} активов сайта.`, `Сильнее всех выросли: ${q.slice(0, 3).map(one).join(', ')}.`, `Сильнее всех упали: ${q.slice(-3).reverse().map(one).join(', ')}.`, [spy && `S&P 500 ${spc(spy.q.ch)}`, btc && `Биткоин ${money(btc.q.price)} $, ${spc(btc.q.ch)} за сутки`].filter(Boolean).join('. ') + '.']
      return { facts, text: facts.join(' '), links: [{ label: 'Карта связей и риск', href: '#/terminal' }, { label: 'Новости рынка', href: '#/alt' }], strict: true }
    }
    if (c.tool === 'news') {
      const r = await fetch(`${import.meta.env.BASE_URL}data/news.json`, { cache: 'no-cache' }), j = (await r.json()) as { updated: string; items: Record<string, Head[]> }, own = new RegExp([a.name.split(/[ (]/)[0], a.ticker, NEWS_TARGETS.find((t) => t.asset === a.id)?.kw?.source].filter(Boolean).join('|').replace(/[$]/g, ''), 'i'), all = j.items[a.id] ?? [], about = all.filter((n) => own.test(n.title)), l = (about.length >= 3 ? about : all).slice(0, 6), q = w.quotes[a.id]
      if (!l.length) return no(`По активу «${a.name}» новостей нет.`, [{ label: 'Новости рынка', href: '#/alt' }])
      const d = (t: string) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
      return { facts: [q ? `${a.name}: ${money(q.price)} $, ${spc(q.ch)} за день.` : a.name, `Заголовки на ${d(j.updated)}, источник Yahoo Finance:`, ...l.map((n) => `${d(n.time)}, ${n.source}: ${n.title}`), 'Связь новости с движением цены не доказана: это только заголовки.'], text: `${a.name}${q ? `: ${money(q.price)} $, ${spc(q.ch)} за день` : ''}. Последние заголовки ниже, на английском.`, links: [...l.slice(0, 4).map((n) => ({ label: n.title, href: n.url, out: true })), { label: 'Полный разбор', href: '#/analyze/' + a.id }], strict: true }
    }
    if (c.tool === 'risk' || c.tool === 'compare') {
      const ids = c.tool === 'risk' ? [a.id] : [...new Set([...c.assets, w.asset, 'spy'])].slice(0, 2), y = await year(ids), facts: string[] = []
      for (const { id, r } of y) { const n = assetById(id)!.name; facts.push(r ? `${n} за последний год: обычный дневной ход около ${P(r.vol / Math.sqrt(252) * 0.6745)}, в худших 5 % дней падение больше ${P(r.va)}, самый плохой день ${spc(r.worst, 1)}, сейчас ниже годового максимума на ${P(r.dd)}, за год ${spc(r.ret, 0)}. Вывод: актив ${r.vol < 0.12 ? 'очень спокойный' : r.vol < 0.25 ? 'спокойный' : r.vol < 0.45 ? 'подвижный' : 'резкий, сильные скачки для него обычны'}.` : `${n}: мало истории, риск не посчитать.`) }
      const k = y.length > 1 && y[0].d && y[1].d ? corr(y[0].d, y[1].d) : null, [r0, r1] = y.map((z) => z.r)
      if (r0 && r1) { const [hi, lo] = r0.vol > r1.vol ? [y[0], y[1]] : [y[1], y[0]]; facts.push(`${assetById(hi.id)!.name} гуляет в ${(hi.r!.vol / lo.r!.vol).toFixed(1).replace('.', ',')} раза сильнее, чем ${assetById(lo.id)!.name}. Вывод: по размаху спокойнее ${assetById(lo.id)!.name}. Доходность за прошлый год о безопасности не говорит.`) }
      if (k) facts.push(`Корреляция между ними ${k.r.toFixed(2).replace('.', ',').replace('-', '−')}: ${Math.abs(k.r) < 0.2 ? 'почти не связаны' : k.r > 0.6 ? 'ходят вместе' : k.r > 0 ? 'связаны слабо' : 'чаще расходятся'}.`)
      return { facts, text: facts.join('\n'), links: c.tool === 'risk' ? [toFc(a), { label: 'Таблица риска', href: '#/terminal' }] : [{ label: 'Сравнить подробно', href: '#/m/compare' }, { label: 'Карта связей', href: '#/terminal' }], strict: true }
    }
    const st = await stats(), s = st?.assets[a.id], H = mode.def, model = bestModel(s, H)
    if (c.tool === 'check') {
      const h = hstat(s, H), m = h?.m[model]; if (!h || !m) return no(`${a.name}: проверить на истории нельзя, ${s?.skip ?? 'нет расчётов'}.`, [{ label: 'Проверка', href: '#/check', asset: a.id }])
      const g = h.m.ai?.vsGarch, facts = [`${a.name}, срок ${hName(mode, H)}, модель ${MODEL_NAME[model]}: ${h.n.toLocaleString('ru-RU')} прогнозов на прошлых данных.`, `Направление угадано в ${pc(m.hit)} случаев, у монетки 50 %.`, `В интервал 80 % цена попала в ${pc(m.cov[1].k)} случаев.`, m.edge[0] > 0 && m.pHolm < 0.05 ? 'Вероятности точнее монетки, и это не случайность.' : 'Предсказывать направление модель не умеет, а ширину хода называет честно.', g ? (g[1] > 0 ? 'Поправка ИИ сделала прогноз точнее, и это не случайность.' : g[2] < 0 ? 'Поправка ИИ для этого актива делает хуже.' : 'Поправка ИИ заметной разницы не дала.') : '']
      return { facts: facts.filter(Boolean), text: facts.filter(Boolean).join(' '), links: [{ label: 'Вся проверка', href: '#/check', asset: a.id }], strict: true }
    }
    if (c.tool === 'trade') {
      const h = await loadHist(a.id), f = await forecast(h, { model, H, N: 2048 }), m = hstat(s, H)?.m[model]
      const facts = [`${a.name}, ${money(h.price)} $. На ${hName(mode, H)}: вверх ${pc(f.sum.pUp)}, вниз ${pc(1 - f.sum.pUp)}. ${strength(f.sum.pUp)}`, `Интервал 80 %: от ${money(h.c[h.c.length - 1] * Math.exp(f.sum.q[1]))} до ${money(h.c[h.c.length - 1] * Math.exp(f.sum.q[5]))} $.`, m ? `На истории направление угадано в ${pc(m.hit)} случаев.` : '', 'Решать, брать или нет, только человеку. Раздел «Анализ» соберёт новости и график и покажет вход, тейк и стоп по правилу.'].filter(Boolean)
      return { facts, text: facts.join(' '), links: [{ label: `Анализ: ${a.name}`, href: '#/analyze/' + a.id }, toFc(a)], strict: true }
    }
    if (c.tool === 'fix') {
      const h = await loadHist(a.id), f = await forecast(h, { model: 'ai', H, N: 2048 }), x = f.ai!, S = h.c[h.c.length - 1], at = (v: number) => money(S * Math.exp(v)), why: Record<string, string> = { vol: 'недавняя волатильность', miss: 'последние промахи самой модели', same: 'то, как было в этот же час раньше', hour: 'время суток', day: 'день недели' }, v = hstat(s, H)?.m.ai?.vsGarch
      if (!x.seen) return no(`${a.name}: истории мало, ИИ в прогноз не вмешивался.`, [toFc(a)])
      const facts = [`${a.name}, срок ${hName(mode, H)}. ИИ ${Math.abs(x.k - 1) < 0.015 ? 'почти не изменил разброс путей' : `${x.k > 1 ? 'расширил' : 'сузил'} разброс путей на ${P(x.k - 1, 0)}`}.`, `Интервал 80 % был от ${at(x.was[0])} до ${at(x.was[1])} $, стал от ${at(f.sum.q[1])} до ${at(f.sum.q[5])} $.`, `Что повлияло сильнее всего: ${[...x.parts].sort((p, q) => Math.abs(q.d) - Math.abs(p.d)).slice(0, 2).map((p) => `${why[p.key]} (${spc(p.d, 0)})`).join(', ')}.`, 'Направление ИИ не меняет, только ширину.', v ? (v[1] > 0 ? 'На проверке с поправкой точнее, чем без неё.' : v[0] > 0 ? 'На проверке с поправкой чуть точнее, но разница в пределах случайности.' : 'На проверке для этого актива поправка не помогла.') : '']
      return { facts: facts.filter(Boolean), text: facts.filter(Boolean).join(' '), links: [toFc(a)], strict: true }
    }
    // прогноз: точный вопрос (уровень, стоп, срок) разбирает ask, общий вопрос получает сводку
    const r = await ask(c.q, a.id, { stats: st }); if (r.text && !r.examples) { const h = await loadHist(a.id).catch(() => null), m = hstat(s, H)?.m[model]; return { facts: [h ? `${a.name}: цена ${money(h.price)} $, данные на ${when(mode, h.t[h.t.length - 1])}.` : a.name, r.text, ...r.lines, m ? `На истории направление угадано в ${pc(m.hit)} случаев, у монетки 50 %.` : ''].filter(Boolean), text: r.text, links: [toFc(a), { label: `Анализ: ${a.name}`, href: '#/analyze/' + a.id }], strict: true } }
    const h = await loadHist(a.id), f = await forecast(h, { model, H, N: 2048 }), S = h.c[h.c.length - 1], up = f.sum.pUp, q = w.quotes[a.id], m = hstat(s, H)?.m[model]
    const facts = [`${a.name}: ${money(h.price)} $${q ? `, ${spc(q.ch)} за день` : ''}.`, `На ${hName(mode, H)}: вверх ${pc(up)}, вниз ${pc(1 - up)}. ${strength(up)}`, `С вероятностью 80 % цена будет от ${money(S * Math.exp(f.sum.q[1]))} до ${money(S * Math.exp(f.sum.q[5]))} $.`, m ? `На истории направление угадано в ${pc(m.hit)} случаев, у монетки 50 %.` : '']
    return { facts: facts.filter(Boolean), text: facts.filter(Boolean).join(' '), links: [toFc(a), { label: `Анализ: ${a.name}`, href: '#/analyze/' + a.id }], strict: true }
  } catch (e) { return no(`${a.name}. ${e instanceof NoForecast ? e.message : 'Источник данных сейчас не отвечает. Попробуй ещё раз чуть позже.'}`) }
}
export const follow = (l: Link) => { if (l.asset) setAsset(l.asset); if (l.out) window.open(l.href, '_blank', 'noopener'); else location.hash = l.href }
