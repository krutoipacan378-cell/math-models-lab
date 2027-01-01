// Обход всех экранов: 390 и 1440 px, тёмная и светлая темы. Пишет снимки и ищет ошибки консоли, вылезание за край,
// текст мельче 13 px и (на компьютере) слабый контраст.  Запуск: node scripts/screens.mjs [маршрут ...]   BASE=… OUT=папка
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:5173/', OUT = process.env.OUT ?? 'screens'
const ALT = ['', 'events', 'ships', 'jets', 'orbit', 'positioning', 'prediction', 'attention', 'insiders', 'power']
const TERM = ['vol-surface', 'portfolio-risk', 'asset-analysis', 'backtest', 'compare', 'aladdin']
mkdirSync(OUT, { recursive: true })
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let routes = process.argv.slice(2)
if (!routes.length) {
  const p = await browser.newPage(); await p.goto(BASE + '#/models', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.toc a')
  const ids = await p.$$eval('.toc a', (a) => a.map((x) => x.getAttribute('href').slice(4))); await p.close()
  routes = ['', 'forecast', 'check', 'analyze', 'terminal', 'models', 'm/klein-bottle', ...ALT.map((x) => 'alt' + (x && '/' + x)), ...new Set([...TERM, ...ids].map((x) => 'm/' + x))]
}
const probe = () => {
  const W = document.documentElement.clientWidth, over = [], small = new Set(), low = new Set()
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
  const rgba = (s) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const bgOf = (e) => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgba(s.backgroundColor); if (c[3] > 0.95) return c; if (c[3] > 0.02) return null } return [255, 255, 255, 1] }
  const scrolls = (e) => { for (e = e.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o !== 'visible') return true } return false }
  for (const e of document.querySelectorAll('#root *')) {
    if (e.closest('.katex, .sr-only, .skip, .maplibregl-map')) continue
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!own) continue
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity === 0) continue
    const t = e.textContent.trim().slice(0, 32)
    if (r.right > W + 1 && !scrolls(e)) over.push(t)
    if (parseFloat(s.fontSize) < 12.9) small.add(`${parseFloat(s.fontSize)} «${t}»`)
    const bg = e instanceof SVGElement ? null : bgOf(e), fg = rgba(s.color)
    if (bg && fg[3] > 0.9 && !e.closest(':disabled')) { const a = lum(fg), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); const big = parseFloat(s.fontSize) >= 24; if (k < (big ? 3 : 4.45)) low.add(`${k.toFixed(1)} «${t}»`) }
  }
  return { page: document.documentElement.scrollWidth - W, over: over.slice(0, 4), small: [...small].slice(0, 5), low: [...low].slice(0, 6), blank: document.querySelector('main')?.innerText.trim().length ?? 0 }
}
let bad = 0
for (const theme of (process.env.THEMES ?? 'dark,light').split(',')) for (const w of (process.env.W ?? '390,1440').split(',').map(Number)) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage(), err = []
  await page.setViewport({ width: w, height: w < 500 ? 844 : 900, isMobile: w < 500, hasTouch: w < 500 })
  await page.evaluateOnNewDocument((t) => { try { localStorage.setItem('mml:theme', JSON.stringify(t)) } catch { /* about:blank */ } }, theme)
  page.on('pageerror', (e) => err.push(String(e).slice(0, 200)))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|CORS|net::ERR/i.test(m.text())) err.push(m.text().slice(0, 200)) })
  for (const r of routes) {
    err.length = 0
    await page.goto('about:blank'); await page.goto(BASE + '#/' + r, { waitUntil: 'domcontentloaded' })
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 7000 }).catch(() => {}); await sleep(900)
    const d = await page.evaluate(probe), name = `${(r || 'today').replace(/\//g, '_')}-${w}-${theme}`
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: process.env.FULL === '1' })
    const issues = [d.page > 0 && `страница шире экрана на ${d.page}`, d.over.length && 'за краем: ' + d.over.join(' | '), d.small.length && 'мелко: ' + d.small.join(' | '), d.low.length && 'контраст: ' + d.low.join(' | '), d.blank < 40 && 'пусто', err.length && 'ОШИБКИ: ' + err.slice(0, 3).join(' | ')].filter(Boolean)
    if (issues.length) { bad++; console.log(`✗ ${name}\n   ${issues.join('\n   ')}`) } else console.log('✓ ' + name)
  }
  await ctx.close()
}
console.log(`\nэкранов с замечаниями: ${bad}`)
await browser.close()
