import { useState } from 'react'
import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { Button } from '../../components/ui'
import { D } from '../../details/common'
import { cmapWith, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'

type P = { init: string; alpha: number; boundary: string; speed: number; height: number; quality: string; cmap: string }

/** Начальная температура пластины на сетке N×N (0..1). */
export function initial(kind: string, N: number) {
  const T = new Float32Array(N * N)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / (N - 1) - 0.5, y = j / (N - 1) - 0.5, r = Math.hypot(x, y)
    let v = 0
    if (kind === 'spot') v = Math.exp(-(r * r) / 0.02)
    else if (kind === 'ring') v = Math.exp(-((r - 0.25) ** 2) / 0.006)
    else if (kind === 'half') v = x < 0 ? 1 : 0
    else if (kind === 'spots') { for (const [a, b] of [[-0.25, -0.2], [0.22, -0.18], [0.05, 0.25], [-0.15, 0.12], [0.3, 0.2]]) v = Math.max(v, Math.exp(-((x - a) ** 2 + (y - b) ** 2) / 0.012)) }
    else if (kind === 'letter') v = (Math.abs(x) < 0.06 && Math.abs(y) < 0.3) || (Math.abs(y) < 0.06 && Math.abs(x) < 0.3) ? 1 : 0
    T[j * N + i] = v
  }
  return T
}
/** Шаг явной схемы FTCS для ∂T/∂t = α∇²T (r = α·dt/h² ≤ 1/4 — устойчиво). */
export function heatStep(T: Float32Array, U: Float32Array, N: number, r: number, insulated: boolean) {
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i
    if (!insulated && (i === 0 || j === 0 || i === N - 1 || j === N - 1)) { U[k] = 0; continue }
    const l = T[j * N + Math.max(0, i - 1)], rr = T[j * N + Math.min(N - 1, i + 1)], d = T[Math.max(0, j - 1) * N + i], u = T[Math.min(N - 1, j + 1) * N + i]
    U[k] = T[k] + r * (l + rr + d + u - 4 * T[k])
  }
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), N = q3(p.quality, 48, 80, 128)
  const [run, setRun] = useState(0)
  const [stat, setStat] = useState({ t: 0, max: 1, mean: 0 })
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.init, p.alpha, p.boundary, p.speed, p.height, p.quality, p.cmap, run]} dist={7} pitch={0.7} build={(root) => {
        let T = initial(p.init, N), U = new Float32Array(N * N)
        const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), idx: number[] = []
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; pos[k * 3] = (i / (N - 1) - 0.5) * 4; pos[k * 3 + 2] = (j / (N - 1) - 0.5) * 4 }
        for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; idx.push(a, a + 1, a + N + 1, a, a + N + 1, a + N) }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx)
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55 })); mesh.position.y = -0.4; root.add(mesh)
        const h = 1 / (N - 1), r = 0.24, dt = (r * h * h) / p.alpha
        let time = 0, acc = 0, lastStat = 0
        const draw = () => {
          let mx = 0, sum = 0
          for (let k = 0; k < N * N; k++) { const v = T[k]; pos[k * 3 + 1] = v * p.height; col.set(cm01(cm, v), k * 3); mx = Math.max(mx, v); sum += v }
          g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.computeVertexNormals()
          return { max: mx, mean: sum / (N * N) }
        }
        setStat({ t: 0, ...draw() })
        if (p.speed <= 0) return
        return (_t, fdt) => {
          // физическое время течёт со скоростью speed·0.0008 ед./с; шагов за кадр — сколько нужно (не больше 60)
          acc += fdt * p.speed * 0.0008
          let steps = 0
          while (acc >= dt && steps < 60) { heatStep(T, U, N, r, p.boundary === 'insulated'); [T, U] = [U, T]; acc -= dt; time += dt; steps++ }
          if (steps >= 60) acc = 0
          const s = draw()
          if (performance.now() - lastStat > 250) { lastStat = performance.now(); setStat({ t: time, ...s }) }
        }
      }} />}
      tex={['\\frac{\\partial T}{\\partial t} = \\hl{\\alpha}\\,\\nabla^2 T', 'T^{k+1}_{ij} = T^k_{ij} + r\\,(T_{i\\pm1,j} + T_{i,j\\pm1} - 4T_{ij}),\\ r = \\tfrac{\\alpha\\,\\Delta t}{h^2} \\le \\tfrac14']}
      caption={p.boundary === 'insulated' ? 'Края теплоизолированы: тепло не уходит, температура выравнивается к среднему.' : 'Края держатся при нуле (холодная рама): тепло уходит наружу, пластина остывает целиком.'}
      facts={[['Время t', stat.t.toFixed(4)], ['Макс. T', stat.max.toFixed(3)], ['Средняя T', stat.mean.toFixed(3)], ['Сетка', `${N} × ${N}`]]}
      bar={{ name: cm, label: 'температура T', range: [0, 1] }}
    >
      <Button onClick={() => setRun((x) => x + 1)}>↺ Перезапустить остывание</Button>
    </GalleryLayout>
  )
}

export const model = defineModel<P>({
  id: 'heat-plate', name: 'Остывание пластины (теплопроводность)', category: 'gallery', type: 'dynamic', order: 31, View,
  summary: 'Двумерное уравнение теплопроводности в реальном времени: рельеф и цвет — температура.',
  paramsSchema: [
    { key: 'init', label: 'Начальный нагрев', kind: 'select', default: 'spots', options: [{ value: 'spot', label: 'Горячая точка в центре' }, { value: 'spots', label: 'Несколько пятен' }, { value: 'ring', label: 'Горячее кольцо' }, { value: 'half', label: 'Половина горячая' }, { value: 'letter', label: 'Крест' }],
      details: D('Как нагрета пластина в момент t = 0.', 'Не число.', 'Не число.', 'Пятна быстро сливаются; кольцо сначала заполняет центр; половина — классическая задача о контакте.', 'Как следы от горячих кружек на столе.', 'T(x, y, 0) = \\hl{T_0}(x, y)') },
    num('alpha', 'Температуропроводность α', 0.2, 5, 0.1, 1, 'Насколько быстро тепло растекается по материалу (условные единицы).', 'Быстрее выравнивание (как медь).', 'Медленнее (как стекло или дерево).', '0.5–2.', 'Медь проводит тепло примерно в 100 раз быстрее стекла.', '\\partial_t T = \\hl{\\alpha}\\nabla^2 T'),
    { key: 'boundary', label: 'Края пластины', kind: 'select', default: 'cold', options: [{ value: 'cold', label: 'Холодные (T = 0)' }, { value: 'insulated', label: 'Теплоизолированные' }],
      details: D('Что происходит на краях: тепло уходит в холодную раму или не уходит вовсе.', 'Не число.', 'Не число.', 'Холодные края — остывание до нуля; изоляция — выравнивание к средней температуре.', 'Пластина на льду против пластины в термосе.', 'T|_{\\partial} = 0\\ \\ \\text{или}\\ \\ \\hl{\\partial_n T} = 0') },
    num('speed', 'Скорость времени', 0, 5, 0.1, 1, 'Сколько физического времени проходит за секунду анимации.', 'Остывание быстрее.', '0 — пауза.', '0.5–2.', 'Как перемотка видео.', 't_{\\text{физ}} = \\hl{v}\\cdot 0.0008\\,t'),
    num('height', 'Высота рельефа', 0, 2, 0.05, 1, 'Вертикальный масштаб: температура как высота.', 'Пики выше.', '0 — плоская цветная карта.', '0.6–1.2.', 'Как рельефная карта температур.', 'y = \\hl{s}\\,T'),
    QUALITY, cmapWith('rainbow'),
  ],
  presets: [{ name: 'Пятна', params: { init: 'spots', alpha: 1, boundary: 'cold' } }, { name: 'Кольцо в изоляции', params: { init: 'ring', boundary: 'insulated' } }, { name: 'Контакт половин', params: { init: 'half', boundary: 'insulated', speed: 2 } }],
  explanation: {
    what: 'Тепло течёт от горячего к холодному со скоростью, пропорциональной кривизне температурного профиля. Пики сглаживаются, впадины заполняются. Мы решаем **уравнение теплопроводности** явной разностной схемой: каждая точка сетки движется к среднему своих соседей.',
    formulas: [{ tex: '\\partial_t T = \\alpha\\,\\nabla^2 T' }, { tex: 'T(\\cdot, t) = G_t * T_0,\\quad G_t = \\frac{e^{-r^2/4\\alpha t}}{4\\pi\\alpha t}', caption: 'Решение на бесконечной плоскости — размытие гауссианой' }],
    watch: 'Острые пики исчезают первыми — мелкие детали затухают быстрее (как e^{−αk²t}). Сравните края: при холодной раме средняя температура падает, при изоляции — остаётся постоянной.',
    applications: 'Охлаждение электроники и процессоров, термообработка металлов, климат-модели, размытие изображений (гауссов фильтр), диффузия веществ, уравнение Блэка–Шоулза сводится к уравнению теплопроводности.',
  },
})
