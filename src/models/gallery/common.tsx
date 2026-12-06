import type { ReactNode } from 'react'
import * as THREE from 'three'
import type { ParamSpec } from '../types'
import { CMAPS, cmap, type CmapName } from '../../lib/colormaps'
import { D } from '../../details/common'
import { Panel } from '../../components/ui'
import { Tex } from '../../components/Formula'
import { Colorbar } from '../../components/Colorbar'
import { fmt } from '../../lib/format'

/** Общие параметры и помощники 3D-галереи. */
const MOBILE = typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches
export const QUALITY: ParamSpec = {
  key: 'quality', label: 'Качество', kind: 'select', default: MOBILE ? 'low' : 'medium',
  options: [{ value: 'low', label: 'Низкое' }, { value: 'medium', label: 'Среднее' }, { value: 'high', label: 'Высокое' }],
  details: D('Детализация сетки, число точек или шагов расчёта. На телефоне по умолчанию «Низкое».', 'Поверхность глаже и детальнее, но кадр считается дольше; на слабых устройствах может подтормаживать.', 'Быстрее и плавнее, но видны грани и «ступеньки».', '«Среднее» — баланс для ноутбука; «Высокое» — для мощного компьютера и скриншотов.', 'Как разрешение видео: 480p, 1080p, 4K.', 'N_{\\text{сетки}} = \\hl{q}\\cdot N_0'),
}
export const CMAP: ParamSpec = {
  key: 'cmap', label: 'Цветовая карта', kind: 'select', default: 'rainbow', options: CMAPS, showIf: () => false,
  details: D('Палитра раскраски: значение (высота, параметр, скорость…) переводится в цвет от начала шкалы к концу. Rainbow: синий → зелёный → жёлтый → красный.', 'Не число.', 'Не число.', 'Viridis/Plasma — для дальтоников и печати; Turbo — яркая радуга; Coolwarm — для величин со знаком.', 'Как легенда на карте высот.', '\\text{цвет} = \\hl{\\mathrm{cmap}}(t),\\ t\\in[0,1]'),
}
export const WIRE: ParamSpec = {
  key: 'wire', label: 'Сетка поверх поверхности', kind: 'boolean', default: false,
  details: D('Показывает параметрическую сетку (u, v) поверх поверхности — видно, как плоский лист «сворачивается» в фигуру.', 'Включено — видны координатные линии и плотность параметризации.', 'Выключено — гладкая поверхность.', 'Полезно, чтобы понять, где параметризация сжимается (особые точки).', 'Как линии на глобусе: меридианы и параллели.', '\\vec r(\\hl{u}, \\hl{v})'),
}
export const q3 = <T,>(q: unknown, low: T, med: T, high: T): T => (q === 'low' ? low : q === 'high' ? high : med)
export const cmOf = (v: unknown) => (CMAPS.some((c) => c.value === v) ? v : 'rainbow') as CmapName

export type Vec3 = [number, number, number]
/** Параметрическая поверхность r(u, v) с раскраской по скаляру s(u, v, точка). */
export function parametric(f: (u: number, v: number) => Vec3, nu: number, nv: number, u: [number, number], v: [number, number], scalar: (u: number, v: number, p: Vec3) => number, cm: CmapName, range?: [number, number]) {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3), sc = new Float32Array((nu + 1) * (nv + 1))
  let k = 0
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const uu = u[0] + ((u[1] - u[0]) * i) / nu, vv = v[0] + ((v[1] - v[0]) * j) / nv, p = f(uu, vv)
    pos.set(p.map((x) => (Number.isFinite(x) ? x : 0)), k * 3); sc[k] = scalar(uu, vv, p); k++
  }
  const idx: number[] = []
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1
    idx.push(a, b, d, a, d, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx)
  colorize(g, sc, cm, range)
  g.computeVertexNormals()
  return g
}
/** Вершинные цвета из массива скаляров через цветовую карту. Возвращает использованный диапазон. */
export function colorize(g: THREE.BufferGeometry, s: ArrayLike<number>, cm: CmapName, range?: [number, number]) {
  let lo = Infinity, hi = -Infinity
  if (range) [lo, hi] = range; else for (let i = 0; i < s.length; i++) if (Number.isFinite(s[i])) { lo = Math.min(lo, s[i]); hi = Math.max(hi, s[i]) }
  const col = new Float32Array(s.length * 3)
  for (let i = 0; i < s.length; i++) { const [r, gg, b] = cmap(cm, (s[i] - lo) / (hi - lo || 1)); col[i * 3] = r / 255; col[i * 3 + 1] = gg / 255; col[i * 3 + 2] = b / 255 }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.userData.range = [lo, hi]
  return [lo, hi] as [number, number]
}
/** Центрирует объект и масштабирует так, чтобы он помещался в шар радиуса R. */
export function fit(o: THREE.Object3D, R = 2) {
  const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 || 1
  o.position.sub(c.multiplyScalar(R / r)); o.scale.setScalar(R / r)
  return o
}
export function surface(g: THREE.BufferGeometry, wire = false, opts: { opacity?: number } = {}) {
  const grp = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.42, metalness: 0.08, transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1 })
  grp.add(new THREE.Mesh(g, mat))
  if (wire) grp.add(new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 })))
  return grp
}
/** Светящаяся линия с вершинными цветами (аддитивное смешение). */
export function glowLine(pts: Float32Array, cols: Float32Array, opacity = 0.95) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  return new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }))
}

/** Раскладка страницы галереи: сцена + формула + цифры + шкала цветов. */
export function GalleryLayout({ scene, tex, caption, facts = [], bar, children }: {
  scene: ReactNode; tex: string | string[]; caption?: string; facts?: [string, string][]; bar?: { name: CmapName; label: string; range: [number, number]; fmt?: (v: number) => string }; children?: ReactNode
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <Panel bodyClass="p-0">{scene}</Panel>
      <div className="space-y-4">
        <Panel title="Формула">
          <div className="space-y-2 overflow-x-auto">{(Array.isArray(tex) ? tex : [tex]).map((t, i) => <Tex key={i} tex={t.replace(/\\hl\{/g, '{\\color{orange}')} display />)}</div>
          {caption && <div className="mt-2 text-[12px] leading-snug text-fg-3">{caption}</div>}
        </Panel>
        {(facts.length > 0 || bar) && (
          <Panel title="Показатели">
            <dl className="space-y-1.5 text-[12px]">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-fg-3">{k}</dt><dd className="num text-right text-fg">{v}</dd></div>)}</dl>
            {bar && <div className="mt-3"><Colorbar name={bar.name} label={bar.label} value={(t) => bar.range[0] + t * (bar.range[1] - bar.range[0])} fmt={bar.fmt ?? ((x) => fmt(x, 2))} /></div>}
          </Panel>
        )}
        {children}
      </div>
    </div>
  )
}

/** Числовой параметр галереи со справкой «Подробнее» в одну строку. */
export const num = (key: string, label: string, min: number, max: number, step: number, def: number, simple: string, inc: string, dec: string, range: string, ex: string, tex?: string, showIf?: (q: Record<string, unknown>) => boolean): ParamSpec =>
  ({ key, label, kind: 'number', min, max, step, default: def, showIf, details: D(simple, inc, dec, range, ex, tex) } as ParamSpec)
/** Цвет из цветовой карты в формате 0..1. */
export const cm01 = (name: CmapName, t: number): [number, number, number] => { const [r, g, b] = cmap(name, Math.max(0, Math.min(1, t))); return [r / 255, g / 255, b / 255] }
/** CMAP с другой палитрой по умолчанию. */
export const cmapWith = (def: CmapName): ParamSpec => ({ ...CMAP, default: def } as ParamSpec)
