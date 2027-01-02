/**
 * Карта раздела Alt Data на MapLibre GL JS. Подложки без ключей: Esri World Dark Gray и Esri World Imagery.
 * Точки передаются массивом; клик по точке → onPick(id). Библиотека грузится лениво — только когда карта на экране.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Map as MLMap, GeoJSONSource } from 'maplibre-gl'
import { useTheme } from '../hooks/useTheme'

/** hollow — кольцо без заливки (для приблизительных мест, напр. новость привязана к региону по упоминанию) */
export type MapPoint = { id: string; lon: number; lat: number; r?: number; color?: string; label?: string; hollow?: boolean }
/** ломаная поверх карты (напр. трасса спутника) */
export type MapLine = { coords: [number, number][]; color?: string }
export type Basemap = 'dark' | 'sat'

/*
 * Подложки без ключей. CARTO dark_all с 2026 г. без ключа отдаёт водяной знак «API KEY REQUIRED» на каждом тайле,
 * поэтому схема — Esri World Dark Gray или World Light Gray (по теме сайта), спутник — Esri World Imagery.
 * Цвета точек приходят как var(--…) и превращаются в настоящие: на спутнике всегда из тёмной палитры.
 */
type Layer = { tiles: string[]; maxzoom: number }
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/'
const BASEMAPS: Record<Basemap | 'light', { label: string; layers: Layer[]; attribution: string }> = {
  dark: {
    label: 'Схема',
    layers: [{ tiles: [ESRI + 'Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16 }, { tiles: [ESRI + 'Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16 }],
    attribution: 'Base map © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, © OpenStreetMap contributors',
  },
  light: {
    label: 'Схема',
    layers: [{ tiles: [ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16 }, { tiles: [ESRI + 'Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16 }],
    attribution: 'Base map © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, © OpenStreetMap contributors',
  },
  sat: {
    label: 'Спутник',
    layers: [{ tiles: [ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}'], maxzoom: 18 }],
    attribution: 'Imagery © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics',
  },
}
const LAYERS = (Object.keys(BASEMAPS) as (Basemap | 'light')[]).flatMap((k) => BASEMAPS[k].layers.map((l, i) => ({ id: `base-${k}-${i}`, base: k, src: `${k}-${i}`, l, attribution: BASEMAPS[k].attribution })))
/** Серые плитки Esri просвечивают на цветной подложке и становятся тёмно-синими (или светло-голубыми) в тон сайту. */
const TINT: Record<Basemap | 'light', string> = { dark: '#0B2340', light: '#CFE0F5', sat: '#05070C' }
const TONE: Record<string, { 'raster-opacity'?: number; 'raster-brightness-max'?: number; 'raster-contrast'?: number }> = { 'base-dark-0': { 'raster-opacity': 0.66, 'raster-brightness-max': 0.52, 'raster-contrast': 0.3 }, 'base-dark-1': { 'raster-opacity': 0.75 }, 'base-light-0': { 'raster-opacity': 0.62 } }
const LS = 'alt:basemap'
const readBase = (key = LS, def: Basemap = 'dark'): Basemap => { try { const v = localStorage.getItem(key); return v === 'sat' || v === 'dark' ? v : def } catch { return def } }

/** Цвет var(--…) → настоящий. dark — взять из тёмной палитры, даже если сайт в светлой теме (для спутника). */
type Paint = (c: string | undefined, fallback: string) => string
function painter(dark: boolean): Paint {
  const el = document.createElement('i'); el.hidden = true; if (dark) el.className = 'dark'
  document.body.appendChild(el)
  const cs = getComputedStyle(el), memo = new Map<string, string>()
  const get = (n: string) => { let v = memo.get(n); if (v === undefined) { v = cs.getPropertyValue(n).trim(); memo.set(n, v) } return v }
  for (const n of ['--fg', '--fg-2', '--fg-3', '--ctl', '--bad', '--accent', '--bg', '--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8', '--r3', '--r5', '--r6', '--r8']) get(n)
  el.remove()
  return (c, fallback) => { const m = (c ?? fallback).match(/^var\((--[\w-]+)\)$/); return m ? memo.get(m[1]) || '#888888' : c ?? fallback }
}
const toGeo = (pts: MapPoint[], paint: Paint) => ({
  type: 'FeatureCollection' as const,
  features: pts.map((p) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] }, properties: { id: p.id, r: p.r ?? 4, c: paint(p.color, 'var(--fg-2)'), label: p.label ?? '', h: !!p.hollow } })),
})

const linesGeo = (ls: MapLine[], paint: Paint) => ({ type: 'FeatureCollection' as const, features: ls.map((l) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: l.coords }, properties: { c: paint(l.color, 'var(--fg-2)') } })) })
const NO_LINES: MapLine[] = []

export function AltMap({ points, lines = NO_LINES, onPick, selected, height = 420, center = [10, 20], zoom = 1.2, baseKey = LS, defaultBase = 'dark', focus, legend }: {
  points: MapPoint[]; lines?: MapLine[]; onPick?: (id: string) => void; selected?: string | null; height?: number | string; center?: [number, number]; zoom?: number
  /** где запоминать выбор подложки и какая по умолчанию (у каждого экрана может быть своя) */
  baseKey?: string; defaultBase?: Basemap
  /** плавно перелететь в точку (меняется объект — карта летит) */
  focus?: { lon: number; lat: number; zoom: number } | null
  /** условные обозначения: на широкой карте плашка поверх, на узкой строка под ней */
  legend?: ReactNode
}) {
  const el = useRef<HTMLDivElement>(null), map = useRef<MLMap | null>(null), ready = useRef(false)
  const [base, setBase] = useState<Basemap>(() => readBase(baseKey, defaultBase))
  const [err, setErr] = useState('')
  const theme = useTheme(), layer: Basemap | 'light' = base === 'sat' ? 'sat' : theme
  const paint = useMemo(() => painter(layer !== 'light'), [layer])
  const paintRef = useRef(paint); paintRef.current = paint
  const layerRef = useRef(layer); layerRef.current = layer
  const pickRef = useRef(onPick); pickRef.current = onPick
  const ptsRef = useRef(points); ptsRef.current = points
  const linesRef = useRef(lines); linesRef.current = lines

  // создание карты (один раз)
  useEffect(() => {
    let disposed = false
    ;(async () => {
      try {
        const [maplibregl, worker] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'), import('maplibre-gl/dist/maplibre-gl.css')])
        // MapLibre 6 ищет воркер рядом со своим файлом; после сборки Vite его там нет — указываем явный адрес
        maplibregl.setWorkerUrl(worker.default)
        if (disposed || !el.current) return
        const m = new maplibregl.Map({
          container: el.current,
          style: {
            version: 8,
            sources: Object.fromEntries(LAYERS.map((x) => [x.src, { type: 'raster', tiles: x.l.tiles, tileSize: 256, maxzoom: x.l.maxzoom, attribution: x.src.endsWith('-0') ? x.attribution : undefined }])),
            layers: [{ id: 'tint', type: 'background' as const, paint: { 'background-color': TINT[layerRef.current] } }, ...LAYERS.map((x) => ({ id: x.id, type: 'raster' as const, source: x.src, paint: TONE[x.id] ?? {}, layout: { visibility: x.base === layerRef.current ? 'visible' as const : 'none' as const } }))],
          },
          center, zoom, attributionControl: { compact: true }, renderWorldCopies: true, dragRotate: false, pitchWithRotate: false,
        })
        m.touchZoomRotate.disableRotation()
        m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
        m.on('load', () => {
          m.addSource('lines', { type: 'geojson', data: linesGeo(linesRef.current, paintRef.current) })
          m.addLayer({ id: 'lines', type: 'line', source: 'lines', paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-opacity': 0.85 } })
          m.addSource('pts', { type: 'geojson', data: toGeo(ptsRef.current, paintRef.current) })
          m.addLayer({ id: 'pts-halo', type: 'circle', source: 'pts', paint: { 'circle-radius': ['+', ['get', 'r'], 4], 'circle-color': ['get', 'c'], 'circle-opacity': ['case', ['get', 'h'], 0, 0.2], 'circle-blur': 0.5 } })
          m.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'c'], 'circle-opacity': ['case', ['get', 'h'], 0.12, 0.85], 'circle-stroke-width': ['case', ['get', 'h'], 1.5, 1], 'circle-stroke-color': ['case', ['get', 'h'], ['get', 'c'], paintRef.current('var(--bg)', '')] } })
          m.addLayer({ id: 'pts-sel', type: 'circle', source: 'pts', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': ['+', ['get', 'r'], 5], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 2, 'circle-stroke-color': paintRef.current('var(--accent)', '') } })
          m.on('click', 'pts', (e: { features?: { properties?: Record<string, unknown> }[] }) => { const id = e.features?.[0]?.properties?.id; if (id != null) pickRef.current?.(String(id)) })
          m.on('mouseenter', 'pts', () => { m.getCanvas().style.cursor = 'pointer' })
          m.on('mouseleave', 'pts', () => { m.getCanvas().style.cursor = '' })
          ready.current = true
        })
        m.on('error', (e) => { if (import.meta.env.DEV) console.warn('[AltMap]', (e as unknown as { error?: Error }).error?.message) })
        map.current = m
        // контейнер мог вырасти, пока грузилась библиотека: первый сигнал о размере MapLibre пропускает
        const fit = new ResizeObserver(() => { const c = m.getCanvas(), d = el.current; if (d && (Math.abs(c.clientWidth - d.clientWidth) > 1 || Math.abs(c.clientHeight - d.clientHeight) > 1)) m.resize() })
        fit.observe(el.current); m.on('load', () => m.resize()); m.on('remove', () => fit.disconnect())
      } catch (e) { setErr((e as Error).message || 'нет WebGL') }
    })()
    return () => { disposed = true; ready.current = false; map.current?.remove(); map.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // данные
  useEffect(() => {
    const m = map.current
    const apply = () => (m?.getSource('pts') as GeoJSONSource | undefined)?.setData(toGeo(points, paint))
    if (m && ready.current) apply(); else if (m) m.once('load', apply)
  }, [points, paint])
  // линии
  useEffect(() => { if (map.current && ready.current) (map.current.getSource('lines') as GeoJSONSource | undefined)?.setData(linesGeo(lines, paint)) }, [lines, paint])
  // выделение
  useEffect(() => {
    const m = map.current; if (!m || !ready.current) return
    m.setFilter('pts-sel', ['==', ['get', 'id'], selected ?? ''])
    // выбранная точка вне видимой области (выбрали строкой в списке) — плавно подвести карту
    const p = selected ? ptsRef.current.find((x) => x.id === selected) : null
    if (p && !m.getBounds().contains([p.lon, p.lat])) m.easeTo({ center: [p.lon, p.lat], duration: 600 })
  }, [selected])
  // перелёт к точке
  useEffect(() => {
    const m = map.current; if (!m || !focus) return
    const go = () => m.flyTo({ center: [focus.lon, focus.lat], zoom: focus.zoom, duration: 1200, essential: true })
    if (ready.current) go(); else m.once('load', go)
  }, [focus])
  // подложка
  useEffect(() => {
    try { localStorage.setItem(baseKey, base) } catch { /* нет доступа — не страшно */ }
    const m = map.current; if (!m) return
    const set = () => {
      LAYERS.forEach((x) => m.getLayer(x.id) && m.setLayoutProperty(x.id, 'visibility', x.base === layerRef.current ? 'visible' : 'none'))
      if (m.getLayer('tint')) m.setPaintProperty('tint', 'background-color', TINT[layerRef.current])
      if (!m.getLayer('pts')) return
      m.setPaintProperty('pts', 'circle-stroke-color', ['case', ['get', 'h'], ['get', 'c'], paintRef.current('var(--bg)', '')])
      m.setPaintProperty('pts-sel', 'circle-stroke-color', paintRef.current('var(--accent)', ''))
    }
    if (ready.current) set(); else m.once('load', set)
  }, [base, layer]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="alt-mapwrap"><div className="alt-map" style={{ height }}>
      {/* размеры инлайном: MapLibre вешает на контейнер класс с position: relative, который перебил бы absolute */}
      <div ref={el} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      {err && <div className="absolute inset-0 flex items-center justify-center px-4 text-center text-[13px] text-[var(--alt-fg-2)]">Карта недоступна: {err}</div>}
      <div className="alt-seg" role="group" aria-label="Подложка карты">
        {(['dark', 'sat'] as Basemap[]).map((k) => <button key={k} type="button" aria-pressed={base === k} onClick={() => setBase(k)}>{BASEMAPS[k].label}</button>)}
      </div>
    </div>{legend && <div className={'alt-legend num' + (base === 'sat' ? ' dark' : '')}>{legend}</div>}</div>
  )
}
export default AltMap
