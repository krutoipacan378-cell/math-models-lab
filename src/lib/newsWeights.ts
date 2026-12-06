/**
 * ВЕСА ОЦЕНКИ НОВОСТЕЙ — всё, что влияет на «силу» новости, настраивается здесь.
 *
 * Сила (1–10) = 1 + 9 · (уверенность модели × вес события × вес источника × множитель «актив в заголовке») ^ STRENGTH_GAMMA
 *
 * • EVENTS — типы событий: регулярное выражение по английскому заголовку, вес (0..1), подсказка направления
 *   (−1 негатив, +1 позитив, 0 — решает модель FinBERT) и русская подпись. Берётся событие с наибольшим весом.
 * • SOURCES — вес источника по домену (подстрока домена). Чем авторитетнее издание, тем выше.
 * • IRRELEVANT_* — признаки «не новостей»: техблоги, туториалы, Show HN и т. п. Они скрываются под «Скрыто: N нерелевантных».
 */

export type EventRule = { re: RegExp; w: number; dir: -1 | 0 | 1; label: string }

export const EVENTS: EventRule[] = [
  { re: /\b(hack(ed|ers?)?|exploit(ed)?|breach(ed)?|stolen|drain(ed)?|heist|attack(ed)? on .*exchange)\b/i, w: 1.0, dir: -1, label: 'Взлом / кража средств' },
  { re: /\b(bankrupt(cy)?|insolven(t|cy)|chapter 11|collapse[sd]?|default(s|ed)? on)\b/i, w: 1.0, dir: -1, label: 'Банкротство / дефолт' },
  { re: /\b(delay(s|ed)?|postpone[sd]?|push(es|ed)? back)\b.*\b(earnings|report|results|filing|10-[kq]|launch|delivery|deliveries)\b|\b(earnings|report|results|filing)\b.*\b(delay(s|ed)?|postpone[sd]?)\b/i, w: 0.9, dir: -1, label: 'Задержка отчётности / запуска' },
  { re: /\b(fraud|sec (charges|sues)|charged|indict(ed|ment)|lawsuits?|sue[sd]?|suing|class action|probe|investigation|subpoena|antitrust)\b/i, w: 0.85, dir: -1, label: 'Суд / расследование' },
  { re: /\b(miss(es|ed)? (estimates|expectations)|cut(s)? (guidance|forecast|outlook)|downgrade[sd]?|layoffs?|job cuts|profit warning)\b/i, w: 0.8, dir: -1, label: 'Слабые результаты / понижение' },
  { re: /\b(beat(s)? (estimates|expectations)|record (revenue|profit|quarter)|raise[sd]? (guidance|forecast|outlook)|upgrade[sd]?|blowout)\b/i, w: 0.8, dir: 1, label: 'Сильные результаты / повышение' },
  { re: /\b(ban(s|ned)?|sanction(s|ed)?|export (controls?|curbs|restrictions)|restrict(s|ed|ions)?|tariffs?)\b/i, w: 0.8, dir: -1, label: 'Запреты / санкции / пошлины' },
  { re: /\b(earnings|quarterly results|revenue|guidance|q[1-4] results|eps)\b/i, w: 0.75, dir: 0, label: 'Отчётность' },
  { re: /\b(etf (approval|approved)|approve[sd]|green[- ]light|partnership|deal|acquir(e|es|ed|ing)|acquisition|merger|contract|buyback)\b/i, w: 0.7, dir: 0, label: 'Сделка / одобрение' },
  { re: /\b(plunge[sd]?|tumble[sd]?|slump(s|ed)?|sink(s)?|sank|sell-?off|plummet(s|ed)?|crash(es|ed)?|tank(s|ed)?)\b/i, w: 0.7, dir: -1, label: 'Резкое падение цены' },
  { re: /\b(surge[sd]?|soar(s|ed)?|rall(y|ies|ied)|jump(s|ed)?|record high|all-time high|skyrocket(s|ed)?)\b/i, w: 0.7, dir: 1, label: 'Резкий рост цены' },
  { re: /\b(down|falls?|fell|drops?|dropped|slides?|slid|declines?|declined|loses?|lost|sheds?)\s+\d[\d.,]*\s?%|\b(falls|fell|drops|dropped|slides|slid|declines|declined|slips|slipped)\b/i, w: 0.6, dir: -1, label: 'Снижение цены' },
  { re: /\b(up|rises?|rose|gains?|gained|climbs?|climbed|adds?|added|jumps?)\s+\d[\d.,]*\s?%|\b(rises|rose|gains|gained|climbs|climbed|rebounds?|rebounded)\b/i, w: 0.6, dir: 1, label: 'Рост цены' },
  { re: /\b(rate (cut|hike)s?|fomc|fed (holds|cuts|raises)|inflation|cpi|interest rates?)\b/i, w: 0.7, dir: 0, label: 'Ставки / макро' },
  { re: /\b(recall(s|ed)?|outage|halt(s|ed)?|suspend(s|ed)?)\b/i, w: 0.7, dir: -1, label: 'Сбой / отзыв / приостановка' },
  { re: /\b(launch(es|ed)?|unveil(s|ed)?|announce[sd]?|introduce[sd]?|release[sd]?)\b/i, w: 0.5, dir: 0, label: 'Анонс / запуск' },
  { re: /\b(overvalued|overpriced|bubble)\b/i, w: 0.3, dir: -1, label: 'Мнение: переоценён' },
  { re: /\b(undervalued|bargain|cheap stock)\b/i, w: 0.3, dir: 1, label: 'Мнение: недооценён' },
  { re: /\b(i think|my (take|view|thoughts)|why i|opinion|could|might|may|prediction|predicts?|should you|is it time|here'?s why|bull case|bear case|hot take|rant)\b|\?\s*$/i, w: 0.25, dir: 0, label: 'Мнение / прогноз' },
]
export const DEFAULT_EVENT: EventRule = { re: /$^/, w: 0.45, dir: 0, label: 'Общая новость' }

/** Вес источника: подстрока домена → вес 0..1. Порядок не важен, берётся первое совпадение. */
export const SOURCES: [string, number][] = [
  ['reuters', 1], ['bloomberg', 1], ['wsj.com', 1], ['ft.com', 1], ['apnews', 1], ['cnbc', 0.95], ['nytimes', 0.95], ['economist', 0.95],
  ['marketwatch', 0.9], ['barrons', 0.9], ['coindesk', 0.9], ['theblock', 0.9], ['finance.yahoo', 0.85], ['investing.com', 0.85], ['bbc', 0.9], ['theguardian', 0.85],
  ['cointelegraph', 0.8], ['decrypt', 0.8], ['techcrunch', 0.8], ['theverge', 0.75], ['businessinsider', 0.75], ['fortune', 0.8], ['axios', 0.85],
  ['benzinga', 0.65], ['seekingalpha', 0.6], ['forbes', 0.65], ['zerohedge', 0.5], ['fool.com', 0.45], ['247wallst', 0.5],
  ['medium.com', 0.45], ['substack', 0.45], ['blogspot', 0.4], ['wordpress', 0.4], ['reddit', 0.4], ['youtube', 0.4], ['news.ycombinator', 0.45], ['github', 0.35], ['dev.to', 0.35],
]
export const DEFAULT_SOURCE_WEIGHT = 0.8

/** Множитель, если актив не упомянут в заголовке (новость найдена по смежному запросу). */
export const NOT_IN_TITLE = 0.6
/** Нелинейность шкалы: < 1 — растягивает слабые оценки вверх. */
export const STRENGTH_GAMMA = 0.75
/** Минимальная уверенность, если направление задано событием, а модель сочла новость нейтральной. */
export const HINT_CONFIDENCE = 0.75

/** Нерелевантные заголовки (техблоги, туториалы, обсуждения). */
export const IRRELEVANT_TITLE = /^(show|ask|launch|tell) hn\b|\b(how to|tutorial|guide to|step[- ]by[- ]step|i built|i made|beginner'?s?|course|cheat ?sheet|introduction to|getting started|deep dive into|benchmark(s|ing)?|open[- ]source|library|framework|sdk|api for|kernels?|compiler|programs? communicate|userspace|driver|linux|rust|python|javascript|typescript|llvm|gpu programming|cuda (programming|kernels?)|homelab|raspberry pi)\b/i
export const IRRELEVANT_SOURCE = /(^|\.)(dev\.to|github\.(io|com)|hashnode|stackoverflow|gitlab|arxiv\.org|lwn\.net|readthedocs|substack\.com\/p\/.*code)$/i
