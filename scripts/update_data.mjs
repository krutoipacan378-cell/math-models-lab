// Обновление рыночных данных без пересборки сайта: скачивает свежие цены (scripts/fetch_data.py),
// сохраняет public/data в main и подменяет только папку data на опубликованном сайте (ветка gh-pages).
// Запуск: node scripts/update_data.mjs   (так же его запускает задача Windows «MathModelsLab — данные»)
import { exec, execSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LOG = join(ROOT, 'scripts', 'update_data.log')
const log = (s) => { const line = `[${new Date().toISOString()}] ${s}`; console.log(line); try { appendFileSync(LOG, line + '\n') } catch { /* без журнала */ } }
const run = (c, cwd = ROOT) => execSync(c, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
const changed = (cwd, path) => { try { execSync(`git diff --cached --quiet -- ${path}`, { cwd }); return false } catch { return true } }

// просмотры Википедии (Alt Data → Attention) собираются параллельно: у источника свой лимит (~3 мин); их сбой не мешает обновить цены
const attention = new Promise((ok) => exec(`"${process.env.MML_PYTHON || 'python'}" scripts/fetch_attention.py`, { cwd: ROOT, encoding: 'utf8' }, (e, out, err) => ok(e ? 'ОШИБКА просмотров Википедии: ' + (err || e.message).slice(-300) : 'просмотры Википедии: ' + out.trim().split('\n').at(-1))))
// электроэнергия США (Alt Data → Power): тоже параллельно, сбой не мешает обновить цены
const power = new Promise((ok) => exec(`"${process.env.MML_PYTHON || 'python'}" scripts/fetch_power.py`, { cwd: ROOT, encoding: 'utf8' }, (e, out, err) => ok(e ? 'ОШИБКА электроэнергии: ' + (err || e.message).slice(-300) : 'электроэнергия: ' + out.trim().split('\n').at(-1))))
// авиация (Alt Data → Jets): TSA и EUROCONTROL
const flights = new Promise((ok) => exec(`"${process.env.MML_PYTHON || 'python'}" scripts/fetch_flights.py`, { cwd: ROOT, encoding: 'utf8' }, (e, out, err) => ok(e ? 'ОШИБКА авиации: ' + (err || e.message).slice(-300) : 'авиация: ' + out.trim().split('\n').at(-1))))
// рынки предсказаний (Alt Data → Prediction): Manifold
const prediction = new Promise((ok) => exec(`"${process.env.MML_PYTHON || 'python'}" scripts/fetch_prediction.py`, { cwd: ROOT, encoding: 'utf8' }, (e, out, err) => ok(e ? 'ОШИБКА предсказаний: ' + (err || e.message).slice(-300) : 'предсказания: ' + out.trim().split('\n').at(-1))))

try {
  run(`"${process.env.MML_PYTHON || 'python'}" scripts/fetch_data.py`)
  log('данные скачаны: ' + run('node -e "const m=require(\'./public/data/meta.json\');console.log(m.updated, \'BRK\', m.assets.brk?.close)"'))
  log(await attention)
  log(await power)
  log(await flights)
  log(await prediction)
  const day = new Date().toISOString().slice(0, 10)
  run('git add public/data')
  if (changed(ROOT, 'public/data')) {
    run(`git commit -q -m "Данные: обновление ${day}" -- public/data`)
    run('git push -q')
    log('main: сохранено')
  } else log('main: без изменений')

  const remote = run('git remote get-url origin')
  const tmp = mkdtempSync(join(tmpdir(), 'mml-pages-'))
  try {
    run(`git clone -q --depth 1 -b gh-pages ${remote} site`, tmp)
    const site = join(tmp, 'site')
    if (!existsSync(join(site, 'index.html'))) throw new Error('в gh-pages нет index.html')
    rmSync(join(site, 'data'), { recursive: true, force: true })
    cpSync(join(ROOT, 'public', 'data'), join(site, 'data'), { recursive: true })
    run('git add -A data', site)
    if (changed(site, 'data')) { run(`git commit -q -m "Данные на сайте: ${day}"`, site); run('git push -q origin HEAD:gh-pages', site); log('сайт: данные обновлены') }
    else log('сайт: уже актуален')
  } finally { rmSync(tmp, { recursive: true, force: true }) }
} catch (e) {
  log('ОШИБКА: ' + (e.stderr?.toString() || e.message).slice(0, 800))
  process.exitCode = 1
}
