// Публикация на GitHub Pages: собирает сайт и отправляет папку dist в ветку gh-pages.  Запуск: npm run deploy
import { execSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
const run = (c, cwd = '.') => execSync(c, { stdio: 'inherit', cwd })
const remote = execSync('git remote get-url origin').toString().trim()
run('npm run build')
writeFileSync('dist/.nojekyll', '')
rmSync('dist/.git', { recursive: true, force: true })
run('git init -q -b gh-pages', 'dist'); run('git add -A', 'dist'); run('git commit -qm "Сборка сайта"', 'dist')
run(`git push -f ${remote} gh-pages`, 'dist')
rmSync('dist/.git', { recursive: true, force: true })
console.log('Готово: https://krutoipacan378-cell.github.io/math-models-lab/ (обновится через 1–2 минуты)')
