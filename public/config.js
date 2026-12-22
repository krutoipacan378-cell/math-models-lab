/*
 * Ключи бесплатных API для раздела «Alt Data».
 * Файл лежит рядом с index.html и подхватывается без пересборки сайта:
 * на GitHub Pages его можно отредактировать прямо в ветке gh-pages (или в public/config.js и сделать deploy).
 *
 * ВНИМАНИЕ: сайт статический — всё, что вписано сюда, видно любому посетителю.
 * Используйте только бесплатные ключи с ограничением по домену/лимитам, никаких платных и секретных.
 * Где получить каждый ключ — README.md, раздел «Alt Data: ключи API».
 * Пустая строка = ключа нет: экран покажет «Добавь ключ … в config.js».
 */
window.ALT_CONFIG = {
  AISSTREAM_API_KEY: '', // Ships — https://aisstream.io
  OPENSKY_CLIENT_ID: '', // Jets — https://opensky-network.org (без ключа: анонимный доступ с лимитами)
  OPENSKY_CLIENT_SECRET: '',
  N2YO_API_KEY: '', // Orbit (необязательно: CelesTrak работает без ключа) — https://www.n2yo.com
  FINNHUB_API_KEY: '', // не нужен: Insiders работает без ключа
  EIA_API_KEY: '', // Power — https://www.eia.gov/opendata
}
