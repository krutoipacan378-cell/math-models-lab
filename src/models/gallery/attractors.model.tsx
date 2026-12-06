import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { cmap } from '../../lib/colormaps'
import { fmt } from '../../lib/format'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, cmOf, fit, glowLine, q3 } from './common'

type P = { system: string; c: number; b: number; a: number; h: number; e: number; speed: number; quality: string; cmap: string }
type Sys = { name: string; f: (x: number, y: number, z: number, k: number) => [number, number, number]; x0: [number, number, number]; dt: number; tex: string[] }
const { sin } = Math

export const SYSTEMS: Record<string, Sys> = {
  rossler: { name: 'Рёсслер', dt: 0.02, x0: [1, 1, 0], f: (x, y, z, c) => [-y - z, x + 0.2 * y, 0.2 + z * (x - c)], tex: ['\\dot x = -y - z', '\\dot y = x + a y', '\\dot z = b + z(x - \\hl{c})'] },
  thomas: { name: 'Томас', dt: 0.06, x0: [0.1, 0, 0], f: (x, y, z, b) => [sin(y) - b * x, sin(z) - b * y, sin(x) - b * z], tex: ['\\dot x = \\sin y - \\hl{b}\\,x', '\\dot y = \\sin z - \\hl{b}\\,y', '\\dot z = \\sin x - \\hl{b}\\,z'] },
  aizawa: { name: 'Аизава', dt: 0.01, x0: [0.1, 0, 0], f: (x, y, z, a) => [(z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y, 0.6 + a * z - z ** 3 / 3 - (x * x + y * y) * (1 + 0.25 * z) + 0.1 * z * x ** 3], tex: ['\\dot x = (z - b)x - d y', '\\dot y = d x + (z - b) y', '\\dot z = c + \\hl{a} z - \\tfrac{z^3}{3} - (x^2 + y^2)(1 + e z) + f z x^3'] },
  halvorsen: { name: 'Хальворсен', dt: 0.008, x0: [-1.48, -1.51, 2.04], f: (x, y, z, a) => [-a * x - 4 * y - 4 * z - y * y, -a * y - 4 * z - 4 * x - z * z, -a * z - 4 * x - 4 * y - x * x], tex: ['\\dot x = -\\hl{a} x - 4y - 4z - y^2', '\\dot y = -\\hl{a} y - 4z - 4x - z^2', '\\dot z = -\\hl{a} z - 4x - 4y - x^2'] },
  dadras: { name: 'Дадрас', dt: 0.006, x0: [1, 1, 1], f: (x, y, z, e) => [y - 3 * x + 2.7 * y * z, 1.7 * y - x * z + z, 2 * x * y - e * z], tex: ['\\dot x = y - a x + b y z', '\\dot y = c y - x z + z', '\\dot z = d x y - \\hl{e}\\,z'] },
}
const paramOf = (p: P) => ({ rossler: p.c, thomas: p.b, aizawa: p.a, halvorsen: p.h, dadras: p.e } as Record<string, number>)[p.system]

/** RK4-интегрирование + скорость |v| в каждой точке. */
export function integrate(s: Sys, k: number, n: number) {
  const pts = new Float32Array(n * 3), spd = new Float32Array(n)
  let [x, y, z] = s.x0
  const h = s.dt
  for (let i = 0; i < n + 300; i++) {
    const a = s.f(x, y, z, k), b = s.f(x + (h / 2) * a[0], y + (h / 2) * a[1], z + (h / 2) * a[2], k)
    const c = s.f(x + (h / 2) * b[0], y + (h / 2) * b[1], z + (h / 2) * b[2], k), d = s.f(x + h * c[0], y + h * c[1], z + h * c[2], k)
    x += (h / 6) * (a[0] + 2 * b[0] + 2 * c[0] + d[0]); y += (h / 6) * (a[1] + 2 * b[1] + 2 * c[1] + d[1]); z += (h / 6) * (a[2] + 2 * b[2] + 2 * c[2] + d[2])
    if (!Number.isFinite(x + y + z) || Math.abs(x) + Math.abs(y) + Math.abs(z) > 1e4) return { pts: pts.subarray(0, Math.max(0, i - 300) * 3), spd: spd.subarray(0, Math.max(0, i - 300)), diverged: true }
    if (i >= 300) { const j = i - 300; pts[j * 3] = x; pts[j * 3 + 1] = z; pts[j * 3 + 2] = y; spd[j] = Math.hypot(...s.f(x, y, z, k)) } // z — вверх
  }
  return { pts, spd, diverged: false }
}

function View({ params: p }: ViewProps<P>) {
  const s = SYSTEMS[p.system] ?? SYSTEMS.thomas, k = paramOf(p), cm = cmOf(p.cmap)
  const n = q3(p.quality, 15000, 40000, 90000) * (p.system === 'thomas' ? 1.5 : 1)
  const data = useMemo(() => integrate(s, k, Math.round(n)), [s, k, n])
  const sorted = useMemo(() => Array.from(data.spd).sort((a, b) => a - b), [data])
  const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0, hi = sorted[Math.floor(sorted.length * 0.98)] ?? 1
  const m = data.spd.length
  return (
    <GalleryLayout
      scene={<Scene3D deps={[data, p.cmap, p.speed]} dist={6} build={(root) => {
        if (!m) return
        const cols = new Float32Array(m * 3)
        for (let i = 0; i < m; i++) { const [r, g, b] = cmap(cm, (data.spd[i] - lo) / (hi - lo || 1)); cols[i * 3] = r / 255; cols[i * 3 + 1] = g / 255; cols[i * 3 + 2] = b / 255 }
        const line = glowLine(data.pts, cols); root.add(line); fit(line, 2.2)
        let shown = p.speed > 0 ? 2 : m
        line.geometry.setDrawRange(0, shown)
        if (p.speed > 0) return (_t, dt) => { shown += dt * p.speed * m / 12; if (shown > m * 1.15) shown = 2; line.geometry.setDrawRange(0, Math.min(m, Math.floor(shown))) }
      }} />}
      tex={s.tex}
      caption="Светящаяся линия — одна траектория, проинтегрированная методом Рунге–Кутты 4-го порядка. Цвет — скорость движения |v|: быстро на внешних витках, медленно у «центров»."
      facts={[['Система', s.name], ['Точек траектории', m.toLocaleString('ru-RU')], ['Шаг dt', String(s.dt)], ['|v| мин–макс', `${fmt(lo, 2)} – ${fmt(hi, 2)}`], ...(data.diverged ? [['Внимание', 'траектория ушла на бесконечность'] as [string, string]] : [])]}
      bar={{ name: cm, label: '|v|', range: [lo, hi] }}
    />
  )
}

const one = (sys: string, key: string, label: string, min: number, max: number, step: number, def: number, simple: string, inc: string, dec: string, range: string, ex: string, tex: string) =>
  ({ key, label, kind: 'number' as const, min, max, step, default: def, showIf: (q: Record<string, unknown>) => q.system === sys, details: D(simple, inc, dec, range, ex, tex) })

export const model = defineModel<P>({
  id: 'strange-attractors', name: 'Странные аттракторы', category: 'gallery', type: 'dynamic', order: 10, View,
  summary: 'Рёсслер, Томас, Аизава, Хальворсен и Дадрас: хаотические траектории в 3D, светящаяся линия с цветом по скорости.',
  paramsSchema: [
    { key: 'system', label: 'Аттрактор', kind: 'select', default: 'thomas', options: Object.entries(SYSTEMS).map(([value, v]) => ({ value, label: v.name })),
      details: D('Какую систему из трёх дифференциальных уравнений интегрировать. Каждая даёт свой узнаваемый «странный аттрактор».', 'Не число.', 'Не число.', 'Все пять — хаотические при значениях по умолчанию.', 'Томас — симметричная «пружина» из синусов; Рёсслер — лента с одной складкой.', '\\dot{\\vec x} = \\hl{\\vec F}(\\vec x)') },
    one('rossler', 'c', 'c (Рёсслер)', 2, 9, 0.05, 5.7, 'Параметр c Рёсслера: управляет «выбросами» траектории вверх по z.', 'Хаос сложнее; каскад удвоений периода ведёт к хаосу около c≈4.2.', 'При c < 4 — простой периодический цикл.', '4–7; классика 5.7.', 'c=2.5 — цикл периода 1, c=3.5 — период 2, c=5.7 — хаос.', '\\dot z = b + z(x - \\hl{c})'),
    one('thomas', 'b', 'b (Томас) — трение', 0.1, 0.33, 0.002, 0.208186, 'Коэффициент «трения» b в системе Томаса.', 'При b > 0.33 траектория стягивается в точку.', 'Меньше трения — хаос «шире»; при b→0 — хаотическое блуждание по решётке.', '0.18–0.22 — красивый хаос; классика 0.208186.', 'Как вязкость жидкости: при большой всё затухает.', '\\dot x = \\sin y - \\hl{b}x'),
    one('aizawa', 'a', 'a (Аизава)', 0.5, 1.1, 0.01, 0.95, 'Параметр a Аизавы: рост по оси z.', 'Траектория шире по вертикали, чаще «прошивает» сферу.', 'Аттрактор сжимается.', '0.7–1.0; классика 0.95.', 'Похоже на яблоко с трубкой через центр.', '\\dot z = c + \\hl{a}z - \\dots'),
    one('halvorsen', 'h', 'a (Хальворсен)', 1.3, 2.3, 0.01, 1.89, 'Параметр затухания a в циклически симметричной системе Хальворсена.', 'Сильнее затухание — аттрактор сжимается к циклу.', 'Слабее — траектория разлетается.', '1.4–2.0; классика 1.89.', 'Три «лепестка» с поворотной симметрией 120°.', '\\dot x = -\\hl{a}x - 4y - 4z - y^2'),
    one('dadras', 'e', 'e (Дадрас)', 6, 12, 0.1, 9, 'Параметр e системы Дадраса: затухание по z.', 'Аттрактор сплющивается.', 'Траектория шире по z.', '7–10; классика 9.', 'Два «крыла», похожие на бабочку.', '\\dot z = dxy - \\hl{e}z'),
    { key: 'speed', label: 'Скорость прорисовки', kind: 'number', min: 0, max: 3, step: 0.1, default: 1,
      details: D('Как быстро траектория «прорастает» на экране. 0 — сразу вся траектория без анимации.', 'Быстрее заполняется аттрактор.', 'Медленнее — видно, как точка движется по виткам.', '0.5–2.', 'Как перемотка замедленной съёмки.', 'N_{\\text{видно}}(t) = \\hl{v}\\,t\\,N/12') },
    QUALITY, CMAP,
  ],
  presets: [
    { name: 'Томас', params: { system: 'thomas', b: 0.208186 } },
    { name: 'Аизава', params: { system: 'aizawa', a: 0.95 } },
    { name: 'Рёсслер · цикл', params: { system: 'rossler', c: 3.5 } },
  ],
  explanation: {
    what: '«Странный аттрактор» — множество, к которому притягиваются траектории хаотической системы. Оно имеет дробную (фрактальную) размерность: траектория бесконечно наматывается, никогда не повторяясь и не пересекая себя. Близкие старты расходятся экспоненциально — это хаос, как у Лоренца.',
    formulas: [{ tex: '\\dot{\\vec x} = \\vec F(\\vec x),\\quad \\vec x \\in \\mathbb R^3' }, { tex: '\\vec x_{k+1} = \\vec x_k + \\tfrac{h}{6}(k_1 + 2k_2 + 2k_3 + k_4)', caption: 'Рунге–Кутта 4-го порядка' }],
    watch: 'Цвет показывает скорость: на «быстрых» участках траектория красная, у медленных центров — синяя. У Рёсслера уменьшите c до 3–4 — хаос превращается в цикл. У Томаса уменьшайте b — аттрактор разрастается.',
    applications: 'Химические реакции (Рёсслер), турбулентность, нейродинамика, хаотическая криптография и генераторы случайных чисел, генеративное искусство.',
  },
})
