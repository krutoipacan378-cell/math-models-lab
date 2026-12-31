/**
 * Единый реестр активов приложения: акции, крипта, сырьё, облигации.
 * Отсюда берут данные «Анализ актива» (профиль для модели истории) и «Риск портфеля»
 * (факторные нагрузки для кнопки «+ Добавить актив»).
 *
 * profile — калибровка ≈ по истории 2019–2024: β к рынку акций, специфическая волатильность, дрейф, частота скачков.
 * factor  — нагрузки на 7 факторов Терминала [Рынок, Ставки, Кредит, Сырьё, USD, Крипто, AI/рост], ожидаемая доходность и специфический риск.
 * q       — поисковый запрос для новостей.
 */
import CONFIG from './assets.config.json'

export type AssetGroup = 'stock' | 'crypto' | 'commodity' | 'index' | 'bond'
export type RegistryAsset = {
  id: string; name: string; ticker: string; group: AssetGroup; cls: string
  profile: { beta: number; idio: number; drift: number; jump: number; binance?: string }
  factor: { B: number[]; mu: number; idio: number }
  q: string
  /** тикер Yahoo Finance (null — котировок нет), пара Binance для крипты, примечание */
  yf: string | null; binance?: string; note?: string
}
export const GROUP_LABEL: Record<AssetGroup, string> = { stock: 'Акции', crypto: 'Крипто', commodity: 'Сырьё', index: 'Индексы', bond: 'Облигации' }

const A = (id: string, name: string, ticker: string, group: AssetGroup, cls: string, profile: RegistryAsset['profile'], factor: RegistryAsset['factor'], q = name): RegistryAsset => ({ id, name, ticker, group, cls, profile, factor, q, yf: null })

/** Калибровка факторной/синтетической модели для известных активов (режимы «Демо» и «Модель»). */
const KNOWN: RegistryAsset[] = [
  A('nvda', 'NVIDIA', 'NVDA', 'stock', 'Акции · полупроводники / AI', { beta: 1.7, idio: 0.45, drift: 0.13, jump: 0.008 }, { B: [1.7, 0, 0, 0, 0, 0, 1.3], mu: 0.25, idio: 0.25 }, 'Nvidia'),
  A('tsla', 'Tesla', 'TSLA', 'stock', 'Акции · авто / энергетика', { beta: 1.9, idio: 0.55, drift: 0.07, jump: 0.01 }, { B: [1.9, 0, 0, 0, 0, 0, 0.6], mu: 0.2, idio: 0.45 }),
  A('pltr', 'Palantir', 'PLTR', 'stock', 'Акции · софт / AI', { beta: 1.8, idio: 0.55, drift: 0.08, jump: 0.012 }, { B: [1.8, 0, 0, 0, 0, 0, 1.2], mu: 0.2, idio: 0.45 }),
  A('ko', 'Coca-Cola', 'KO', 'stock', 'Акции · потребительские товары', { beta: 0.55, idio: 0.13, drift: 0.03, jump: 0.001 }, { B: [0.55, 0.3, 0, 0, 0, 0, 0], mu: 0.07, idio: 0.13 }),
  A('mcd', "McDonald's", 'MCD', 'stock', 'Акции · рестораны', { beta: 0.65, idio: 0.14, drift: 0.035, jump: 0.001 }, { B: [0.65, 0.2, 0, 0, 0, 0, 0], mu: 0.08, idio: 0.14 }),
  A('spcx', 'SpaceX', 'SPCX', 'stock', 'Акции · космос / спутниковая связь', { beta: 0.8, idio: 0.3, drift: 0.12, jump: 0.003 }, { B: [0.8, 0, 0, 0, 0, 0, 0.3], mu: 0.18, idio: 0.3 }),
  A('btc', 'Bitcoin', 'BTC', 'crypto', 'Крипто · L1 / цифровое золото', { beta: 0.3, idio: 0.58, drift: 0.28, jump: 0.01, binance: 'BTC' }, { B: [0.3, 0, 0, 0, 0, 1, 0], mu: 0.3, idio: 0.2 }),
  A('eth', 'Ethereum', 'ETH', 'crypto', 'Крипто · смарт-контракты', { beta: 0.3, idio: 0.72, drift: 0.28, jump: 0.012, binance: 'ETH' }, { B: [0.3, 0, 0, 0, 0, 1.25, 0.1], mu: 0.3, idio: 0.3 }),
  A('sol', 'Solana', 'SOL', 'crypto', 'Крипто · высокопроизводительный L1', { beta: 0.35, idio: 0.95, drift: 0.3, jump: 0.018, binance: 'SOL' }, { B: [0.35, 0, 0, 0, 0, 1.5, 0.2], mu: 0.35, idio: 0.55 }, 'Solana crypto'),
  A('ton', 'Toncoin', 'TON', 'crypto', 'Крипто · L1 экосистемы Telegram', { beta: 0.3, idio: 0.85, drift: 0.15, jump: 0.015, binance: 'TON' }, { B: [0.3, 0, 0, 0, 0, 1.2, 0], mu: 0.15, idio: 0.6 }),
  A('gold', 'Золото', 'XAU · PAXG', 'commodity', 'Сырьё · драгметаллы, защитный актив', { beta: 0.1, idio: 0.14, drift: 0.07, jump: 0.002, binance: 'PAXG' }, { B: [0, 0.3, 0, 0.5, -0.6, 0, 0], mu: 0.045, idio: 0.12 }, 'gold price'),
  A('silver', 'Серебро', 'XAG', 'commodity', 'Сырьё · драгметалл + промышленный спрос', { beta: 0.3, idio: 0.27, drift: 0.05, jump: 0.004 }, { B: [0.3, 0.2, 0, 0.9, -0.5, 0, 0], mu: 0.04, idio: 0.2 }, 'silver price'),
  A('aapl', 'Apple', 'AAPL', 'stock', 'Акции · потребительская электроника', { beta: 1.15, idio: 0.2, drift: 0.09, jump: 0.003 }, { B: [1.15, 0, 0, 0, 0, 0, 0.5], mu: 0.14, idio: 0.2 }, 'Apple stock'),
  A('msft', 'Microsoft', 'MSFT', 'stock', 'Акции · облако / софт / AI', { beta: 1.1, idio: 0.17, drift: 0.1, jump: 0.002 }, { B: [1.1, 0, 0, 0, 0, 0, 0.6], mu: 0.15, idio: 0.17 }),
  A('amzn', 'Amazon', 'AMZN', 'stock', 'Акции · e-commerce / облако AWS', { beta: 1.3, idio: 0.25, drift: 0.08, jump: 0.004 }, { B: [1.3, 0, 0, 0, 0, 0, 0.5], mu: 0.14, idio: 0.24 }, 'Amazon stock'),
  A('googl', 'Alphabet (Google)', 'GOOGL', 'stock', 'Акции · реклама / облако / AI', { beta: 1.15, idio: 0.22, drift: 0.09, jump: 0.003 }, { B: [1.15, 0, 0, 0, 0, 0, 0.55], mu: 0.14, idio: 0.22 }, 'Alphabet Google'),
  A('meta', 'Meta', 'META', 'stock', 'Акции · соцсети / реклама / AI', { beta: 1.35, idio: 0.32, drift: 0.1, jump: 0.006 }, { B: [1.35, 0, 0, 0, 0, 0, 0.7], mu: 0.16, idio: 0.3 }, 'Meta Platforms'),
  A('amd', 'AMD', 'AMD', 'stock', 'Акции · полупроводники', { beta: 1.75, idio: 0.4, drift: 0.09, jump: 0.007 }, { B: [1.75, 0, 0, 0, 0, 0, 1.0], mu: 0.18, idio: 0.38 }, 'AMD chips'),
  A('avgo', 'Broadcom', 'AVGO', 'stock', 'Акции · полупроводники / сети для AI', { beta: 1.3, idio: 0.28, drift: 0.13, jump: 0.004 }, { B: [1.3, 0, 0, 0, 0, 0, 0.9], mu: 0.2, idio: 0.26 }),
  A('nflx', 'Netflix', 'NFLX', 'stock', 'Акции · стриминг', { beta: 1.2, idio: 0.35, drift: 0.08, jump: 0.006 }, { B: [1.2, 0, 0, 0, 0, 0, 0.3], mu: 0.13, idio: 0.33 }),
  A('jpm', 'JPMorgan', 'JPM', 'stock', 'Акции · банки', { beta: 1.05, idio: 0.18, drift: 0.06, jump: 0.002 }, { B: [1.05, -0.3, 0.6, 0, 0, 0, 0], mu: 0.11, idio: 0.17 }, 'JPMorgan Chase'),
  A('brk', 'Berkshire Hathaway', 'BRK.B', 'stock', 'Акции · конгломерат Баффетта', { beta: 0.85, idio: 0.12, drift: 0.05, jump: 0.001 }, { B: [0.85, 0, 0.2, 0, 0, 0, 0], mu: 0.1, idio: 0.12 }),
  A('coin', 'Coinbase', 'COIN', 'stock', 'Акции · криптобиржа', { beta: 1.6, idio: 0.6, drift: 0.05, jump: 0.012 }, { B: [1.6, 0, 0, 0, 0, 1.1, 0.2], mu: 0.2, idio: 0.5 }),
  A('xrp', 'XRP', 'XRP', 'crypto', 'Крипто · платёжная сеть Ripple', { beta: 0.3, idio: 0.85, drift: 0.12, jump: 0.015, binance: 'XRP' }, { B: [0.3, 0, 0, 0, 0, 1.2, 0], mu: 0.15, idio: 0.55 }, 'XRP Ripple'),
  A('ust', 'UST 10Y', 'UST 10Y', 'bond', 'Облигации · казначейские США 10 лет', { beta: -0.1, idio: 0.07, drift: 0.035, jump: 0.0005 }, { B: [0, 1.3, 0, 0, 0, 0, 0], mu: 0.04, idio: 0.01 }, 'Treasury yields'),
  A('ig', 'IG Credit', 'LQD', 'bond', 'Облигации · корпоративные инвестиционного уровня', { beta: 0.15, idio: 0.06, drift: 0.04, jump: 0.0005 }, { B: [0, 0.9, 0.8, 0, 0, 0, 0], mu: 0.05, idio: 0.015 }, 'corporate bonds'),
  A('spy', 'S&P 500 (SPY)', 'SPY', 'index', 'Индекс · 500 крупнейших компаний США', { beta: 1, idio: 0.02, drift: 0.07, jump: 0.002 }, { B: [1, 0, 0, 0, 0, 0, 0.1], mu: 0.09, idio: 0.02 }, 'S&P 500'),
  A('qqq', 'Nasdaq-100 (QQQ)', 'QQQ', 'index', 'Индекс · 100 крупнейших нефинансовых компаний Nasdaq', { beta: 1.2, idio: 0.06, drift: 0.1, jump: 0.003 }, { B: [1.2, 0, 0, 0, 0, 0, 0.5], mu: 0.12, idio: 0.06 }, 'Nasdaq'),
]
type Cfg = { id: string; name: string; yf: string | null; cg?: string; group: AssetGroup; binance?: string; note?: string; cls?: string; q?: string }
const DEF: Record<AssetGroup, Pick<RegistryAsset, 'cls' | 'profile' | 'factor'>> = {
  stock: { cls: 'Акции', profile: { beta: 1.1, idio: 0.3, drift: 0.07, jump: 0.004 }, factor: { B: [1.1, 0, 0, 0, 0, 0, 0.3], mu: 0.12, idio: 0.3 } },
  crypto: { cls: 'Крипто', profile: { beta: 0.3, idio: 0.85, drift: 0.15, jump: 0.015 }, factor: { B: [0.3, 0, 0, 0, 0, 1.2, 0], mu: 0.15, idio: 0.55 } },
  commodity: { cls: 'Сырьё', profile: { beta: 0.2, idio: 0.25, drift: 0.04, jump: 0.003 }, factor: { B: [0.2, 0, 0, 0.8, -0.3, 0, 0], mu: 0.04, idio: 0.2 } },
  index: { cls: 'Индекс / ETF', profile: { beta: 1, idio: 0.05, drift: 0.07, jump: 0.002 }, factor: { B: [1, 0, 0, 0, 0, 0, 0.1], mu: 0.09, idio: 0.05 } },
  bond: { cls: 'Облигации', profile: { beta: 0, idio: 0.07, drift: 0.035, jump: 0.0005 }, factor: { B: [0, 1, 0.3, 0, 0, 0, 0], mu: 0.04, idio: 0.02 } },
}
/** Единый реестр: строки из assets.config.json + калибровка из KNOWN (или значения по умолчанию для группы). */
export const REGISTRY: RegistryAsset[] = (CONFIG.assets as Cfg[]).map((c) => {
  const k = KNOWN.find((x) => x.id === c.id), d = DEF[c.group] ?? DEF.stock
  const ticker = c.yf ? c.yf.replace(/=F$/, '').replace(/-USD$/, '').replace(/^TON\d+$/, 'TON') : k?.ticker ?? c.id.toUpperCase()
  return { id: c.id, name: c.name, ticker: k && c.group !== 'bond' ? k.ticker.replace(' · PAXG', '') : ticker, group: c.group, cls: c.cls ?? k?.cls ?? d.cls,
    profile: k?.profile ?? d.profile, factor: k?.factor ?? d.factor, q: c.q ?? k?.q ?? c.name, yf: c.yf, binance: c.binance, note: c.note }
})
export const assetById = (id: string) => REGISTRY.find((a) => a.id === id)

/** Бессрочные контракты Binance для активов реестра, у которых тикер отличается от «тикер+USDT». null — контракта нет. */
const PERP: Record<string, string | null> = { gold: 'XAUUSDT', silver: 'XAGUSDT', brk: 'BRKBUSDT', spcx: 'SPCXUSDT', ton: 'GRAMUSDT', ust: null, ig: null }
export const perpOf = (a: RegistryAsset): string | null => (a.id in PERP ? PERP[a.id] : a.binance ?? a.ticker.replace(/[^A-Z0-9]/g, '') + 'USDT')
