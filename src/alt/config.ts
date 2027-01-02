/** Ключи API раздела Alt Data: читаются из public/config.js (window.ALT_CONFIG), по умолчанию пустые. */
export type KeyName = 'AISSTREAM_API_KEY' | 'OPENSKY_CLIENT_ID' | 'OPENSKY_CLIENT_SECRET' | 'N2YO_API_KEY' | 'FINNHUB_API_KEY' | 'EIA_API_KEY'

export type KeyDoc = { key: KeyName; screen: string; required: boolean; where: string; how: string }

/** Справочник ключей: какой экран использует, где бесплатно получить. Дублируется в README. */
export const KEY_DOCS: KeyDoc[] = [
  { key: 'AISSTREAM_API_KEY', screen: 'Суда', required: true, where: 'https://aisstream.io', how: 'Войти через GitHub, затем API Keys, затем Create' },
  { key: 'OPENSKY_CLIENT_ID', screen: 'Авиация', required: false, where: 'https://opensky-network.org', how: 'Регистрация, затем Account, затем API Client (без ключа — анонимный доступ с лимитом)' },
  { key: 'OPENSKY_CLIENT_SECRET', screen: 'Авиация', required: false, where: 'https://opensky-network.org', how: 'Выдаётся вместе с OPENSKY_CLIENT_ID' },
  { key: 'N2YO_API_KEY', screen: 'Спутники', required: false, where: 'https://www.n2yo.com/login/register/', how: 'Регистрация, затем профиль, затем API key (без ключа — орбиты из CelesTrak)' },
  { key: 'FINNHUB_API_KEY', screen: 'Инсайдеры', required: false, where: 'https://finnhub.io/register', how: 'Регистрация, затем Dashboard, затем API key (бесплатный план)' },
  { key: 'EIA_API_KEY', screen: 'Энергия', required: false, where: 'https://www.eia.gov/opendata/register.php', how: 'Указать e-mail, затем ключ придёт письмом' },
]

declare global { interface Window { ALT_CONFIG?: Partial<Record<KeyName, string>> } }

export function getKey(k: KeyName): string {
  try { const v = window.ALT_CONFIG?.[k]; return typeof v === 'string' ? v.trim() : '' } catch { return '' }
}
export const hasKey = (k: KeyName) => getKey(k).length > 0
export const keyDoc = (k: KeyName) => KEY_DOCS.find((d) => d.key === k)!
