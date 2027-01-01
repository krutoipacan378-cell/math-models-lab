// Смоук-тест: открывает каждую модель в headless Chrome, жмёт «Запуск», ждёт окончания,
// печатает ключевые показатели и ошибки консоли.  Запуск: node scripts/smoke.mjs [id ...]
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE ?? 'http://localhost:5173/'
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--window-size=1440,1000'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 1000 })
const errors = []
page.on('console', (m) => { if (m.type() === 'error' && !/gdelt|algolia|Failed to load resource|CORS/i.test(m.text())) errors.push(m.text()) }) // сетевые ошибки новостных API не считаем
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(BASE + '#/models', { waitUntil: 'networkidle2' })
let ids = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!ids.length) ids = await page.$$eval('.toc a[href^="#/m/"]', (as) => as.map((a) => a.getAttribute('href').slice(4)))
const shots = process.argv.includes('--shots')

for (const id of ids) {
  errors.length = 0
  await page.goto(BASE + '#/m/' + id, { waitUntil: 'networkidle2' })
  await new Promise((r) => setTimeout(r, 900))
  const started = await page.evaluate(() => {
    const b = [...document.querySelectorAll('main button')].find((b) => b.textContent.includes('Запуск'))
    if (b) { b.click(); return true }
    return false
  })
  if (started) {
    await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.textContent.includes('Заново')), { timeout: 90000 }).catch(() => errors.push('TIMEOUT'))
  } else await new Promise((r) => setTimeout(r, 1200))
  const stats = await page.evaluate(() => [...document.querySelectorAll('main .num')].slice(0, 0).length ? '' :
    [...document.querySelectorAll('main [data-stat], main .grid.gap-px > div')].map((d) => d.innerText.replace(/\s*\n\s*/g, ' ')).join(' | '))
  console.log(`\n■ ${id}${started ? ' (sim)' : ''}\n  ${stats || '(нет StatsCard)'}`)
  if (errors.length) console.log('  ERRORS:', errors.slice(0, 5).join('\n    '))
  if (shots) await page.screenshot({ path: `${process.env.SHOTDIR ?? '.'}/${id}.png`, fullPage: false })
}
await browser.close()
