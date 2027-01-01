// Проверка пресетов: для каждой модели по очереди нажимает кнопки пресетов, запускает (если есть «Запуск») и печатает StatsCard.
// Запуск: node scripts/check-presets.mjs <id> [<id> ...]
import puppeteer from 'puppeteer-core'
const BASE = process.env.BASE ?? 'http://localhost:5173/'
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 1000 })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
for (const id of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  await page.goto(BASE + '#/m/' + id, { waitUntil: 'networkidle2' })
  await sleep(500)
  const names = await page.$$eval('aside ~ * button, main button', (bs) => bs.filter((b) => b.closest('div')?.previousElementSibling?.textContent?.includes('Пресеты') || b.parentElement?.previousElementSibling?.textContent?.match(/пресеты/i)).map((b) => b.textContent))
  for (const name of names) {
    errors.length = 0
    await page.evaluate((n) => [...document.querySelectorAll('main button')].find((b) => b.textContent === n)?.click(), name)
    await sleep(700)
    const started = await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((b) => b.textContent.includes('Запуск') || b.textContent.includes('Заново')); if (b) { b.click(); return true } return false })
    if (started) await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.textContent.includes('Заново')) && !document.body.innerText.includes('Пауза'), { timeout: 90000 }).catch(() => errors.push('TIMEOUT'))
    else await sleep(1500)
    const stats = await page.evaluate(() => [...document.querySelectorAll('main [data-stat], main .grid.gap-px > div')].map((d) => d.innerText.replace(/\s*\n\s*/g, ' ')).join(' | '))
    console.log(`■ ${id} / ${name}\n  ${stats}`)
    if (process.argv.includes('--shots')) await page.screenshot({ path: `${process.env.SHOTDIR ?? '.'}/${id}-${names.indexOf(name)}.png` })
    if (errors.length) console.log('  ERRORS:', errors.slice(0, 3).join('\n    '))
  }
}
await browser.close()
