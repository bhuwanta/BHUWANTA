'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { shabadPlotHref } from '@/lib/shabad-plot'
import dynamic from 'next/dynamic'
import logoImg from '@/images/bhuwanta-logo-horizontal.png'
import {
  ArrowLeft,
  ChevronDown,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Layers,
  MapPin,
  Navigation,
  RotateCcw,
  Search,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { LayoutScene, type OverlayItem, type PlotVisual, type Quality, type SceneMode } from './LayoutScene'
import { LANDMARK_COLORS, landmarkIcon, landmarkHue } from './region'
import { SATELLITE_CREDIT } from './satellite'
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  googleMapsLink,
  latLonToWorld,
  NEUTRAL_PLOT_COLOR,
  resolvePlotStatus,
  worldToLatLon,
  type ContextLabel,
  type LayoutDataset,
  type LayoutPlot,
  type LayoutProjectConfig,
  type PlotCategory,
  type PlotStatus,
  type RegionBase,
  type RegionDataset,
} from '@/lib/layout3d/types'
import { toLayoutOnly, toSatelliteView } from '@/lib/layout3d/layoutOnly'
import { displayImagePosition, sanityImageAtWidth } from '@/lib/image-display'

// Lead-capture download (same flow as the project page); loads on first use
const DownloadPopup = dynamic(() => import('@/components/ui/DownloadPopup').then((m) => m.DownloadPopup), { ssr: false })

type ColorMode = 'layout' | 'status'
type StatusFilter = 'all' | PlotStatus
/** A location highlight (pinned landmark, or a brochure highlight without a verified position) */
type Highlight = { n: string; sub?: string; k: string; min?: number; bmin?: number; points?: string[]; pinned: boolean }

type MenuKey = 'aerial' | 'plot' | 'project' | 'nearby' | 'rings'

interface Props {
  project: LayoutProjectConfig
  backHref?: string
}

/** link key for the project itself in the Nearby list (no landmark uses this name) */
const PROJECT_LINK = '__project__'

const GLASS = 'bg-slate-950/80 backdrop-blur-xl border border-white/10 shadow-2xl shadow-black/30'
/** Bottom offset on phones: drawers and buttons sit above the menu strip */
const ABOVE_STRIP = 'bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+3.4rem)] desk:bottom-[max(0.75rem,env(safe-area-inset-bottom))]'

const MENU: Array<{ key: MenuKey; label: string; short: string; color: string }> = [
  { key: 'aerial', label: 'Aerial 360° View', short: 'Aerial 360°', color: '#3b82f6' },
  { key: 'plot', label: 'Plot Details', short: 'Plots', color: '#22c55e' },
  { key: 'project', label: 'Project Details', short: 'Project', color: '#f59e0b' },
  { key: 'nearby', label: 'Nearby Locations', short: 'Nearby', color: '#a855f7' },
  { key: 'rings', label: 'ORR & RRR', short: 'ORR & RRR', color: '#f43f5e' },
]

function inkFor(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b < 140 ? '#ffffff' : '#2a2622'
}

/** The longest mapped RRR alignment (its label sits at the middle). */
function rrrMain(region: RegionDataset): [number, number][] | undefined {
  const lines = region.rrr.lines?.map((r) => r.l) ?? region.rrr.north ?? []
  return lines.reduce<[number, number][] | undefined>((a, b) => (!a || b.length > a.length ? b : a), undefined)
}

/** ORR exits named on the Nearby map */
const NEARBY_EXITS = /^ORR Exit (16|17|18)\b/i

/** which section of the Nearby list a place belongs in */
function nearbySection(h: { n: string; k: string }): string {
  if (h.k === 'education') return 'Schools & colleges'
  if (h.k === 'industry') return 'Industry & SEZs'
  if (h.k === 'town' || /\btown\b|mandal/i.test(h.n) || /^(parigi|chevella)$/i.test(h.n)) return 'Towns'
  if (h.k === 'transport' || h.k === 'airport') return 'Roads, ORR & airport'
  return 'Spiritual centres & villas'
}
const SECTION_HUES: Record<string, string> = {
  'Schools & colleges': '#84cc16',
  'Industry & SEZs': '#f59e0b',
  Towns: '#eab308',
  'Roads, ORR & airport': '#06b6d4',
  'Spiritual centres & villas': '#fb923c',
}

/** Nearby list row colours: a stripe and tint in the place's map colour, stronger when picked */
function rowTheme(hue: string, picked: boolean): React.CSSProperties {
  return { borderLeftColor: hue, background: picked ? `${hue}38` : `${hue}12` }
}

/** a ring road's northmost, eastmost, southmost and westmost points ([lat, lon]) */
function ringSides(pts: [number, number][]): [number, number][] {
  if (!pts.length) return []
  const pick = (better: (a: [number, number], b: [number, number]) => boolean) => pts.reduce((b, p) => (better(p, b) ? p : b))
  return [pick((a, b) => a[0] > b[0]), pick((a, b) => a[1] > b[1]), pick((a, b) => a[0] < b[0]), pick((a, b) => a[1] < b[1])]
}

const RRR_STATUS = { proposed: 'proposed', construction: 'under construction', open: 'open' } as const

function bboxOf(plots: LayoutPlot[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of plots)
    for (let i = 0; i < p.p.length; i += 2) {
      x0 = Math.min(x0, p.p[i]); x1 = Math.max(x1, p.p[i])
      y0 = Math.min(y0, p.p[i + 1]); y1 = Math.max(y1, p.p[i + 1])
    }
  return { x0, y0, x1, y1 }
}

function centreOf(plot: LayoutPlot) {
  let x = 0, y = 0
  const n = plot.p.length / 2
  for (let i = 0; i < plot.p.length; i += 2) { x += plot.p[i]; y += plot.p[i + 1] }
  return { x: x / n, y: y / n }
}

/** Phones, tablets and low-end machines get the lighter rendering tier. */
function detectQuality(): Quality {
  if (typeof window === 'undefined') return 'high'
  const nav = navigator as Navigator & { deviceMemory?: number }
  const small = Math.min(window.innerWidth, window.innerHeight) < 600
  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  const weak = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4
  return small || coarse || weak ? 'low' : 'high'
}

const PLACE_PRIORITY: Record<string, number> = { town: 52, suburb: 45, village: 42, hamlet: 32, college: 56, university: 56, hospital: 50, townhall: 50 }

/** Middle of the gold triangle drawn on the Nearby map (its links with tone 'gold'), or null. */
function goldCentre(region: RegionDataset): [number, number] | null {
  const pts = (region.links ?? []).filter((k) => k.tone === 'gold').flatMap((k) => k.l as [number, number][])
  const c = [...new Map(pts.map((p) => [p.join(','), p])).values()]
  if (!c.length) return null
  return [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length]
}

export function LayoutTwinViewer({ project, backHref = '/projects/vian-vally' }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<LayoutScene | null>(null)
  // DOM registry for the HTML pins (stable across renders; written by callback refs)
  const [overlayEls] = useState(() => new Map<string, HTMLDivElement>())
  const compassRef = useRef<HTMLDivElement>(null)

  const [data, setData] = useState<LayoutDataset | null>(null)
  const [region, setRegion] = useState<RegionDataset | null>(null)
  const [regionBase, setRegionBase] = useState<RegionBase | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [contextLost, setContextLost] = useState(false)
  const [sceneKey, setSceneKey] = useState(0)
  const [ready, setReady] = useState(false)
  // Default view: availability colours (available green, booked amber, sold red)
  const [colorMode, setColorMode] = useState<ColorMode>('status')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  /** plot-type group filter (Available / Mortgage / Commercial) for projects that define `plotTypes` */
  const [groupFilter, setGroupFilter] = useState<'all' | 'Available' | 'Mortgage' | 'Commercial' | 'Sold'>('all')
  const [venture, setVenture] = useState<string>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [showLabels, setShowLabels] = useState(true)
  const [menu, setMenu] = useState<MenuKey>('aerial')
  /** which side panel is open (separate from the active menu item so panels can be closed) */
  const [panel, setPanel] = useState<MenuKey | null>(null)
  const [sceneMode, setSceneMode] = useState<SceneMode>('site')
  /** regional view to fly to once its panel is on screen (the framing must leave the panel's space free) */
  const [modeRequest, setModeRequest] = useState<{ mode: SceneMode } | null>(null)
  const [legendOpen, setLegendOpen] = useState(false)
  /** the location highlight whose details pop-up is open */
  const [openHighlight, setOpenHighlight] = useState<Highlight | null>(null)
  /** the Nearby list row whose line to its map pin is showing (none until one is tapped) */
  const [linked, setLinked] = useState<string | null>(null)

  /** every brochure highlight, nearest first: pinned landmarks plus those without a verified position */
  const highlights: Highlight[] = useMemo(() => {
    if (!region) return []
    const all: Highlight[] = [
      ...region.landmarks.map((l) => ({ n: l.n, sub: l.sub, k: l.k, min: l.min, bmin: l.bmin, points: l.points, pinned: true })),
      // the layout's road widths are not a nearby place, so they stay out of this list
      ...(region.unpinned ?? []).filter((u) => !/road widths/i.test(u.n)).map((u) => ({ n: u.n, sub: u.sub, k: u.k, bmin: u.bmin, points: u.points, pinned: false })),
    ]
    return all.sort((a, b) => (a.bmin ?? a.min ?? 999) - (b.bmin ?? b.min ?? 999))
  }, [region])

  /** the Nearby list in sections (schools & colleges together, etc.), nearest section first */
  const nearbySections = useMemo(() => {
    const groups = new Map<string, Highlight[]>()
    for (const h of highlights) {
      const g = nearbySection(h)
      groups.set(g, [...(groups.get(g) ?? []), h])
    }
    return [...groups.entries()].map(([title, items]) => ({ title, items, hue: SECTION_HUES[title] ?? '#94a3b8' }))
  }, [highlights])

  /**
   * Where a Nearby list row points on the map: its own pin, or for the few rows with no position of
   * their own, the project (the layout's road widths) or the pinned place named in the row (villas at Kandawada).
   */
  const linkTarget = useCallback(
    (row: Highlight): string | null => {
      if (row.pinned) return row.n
      if ((row.bmin ?? row.min) === 0) return PROJECT_LINK
      const words = row.n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4)
      const named = region?.landmarks.find((l) => words.some((w) => l.n.toLowerCase().includes(w)))
      return named?.n ?? null
    },
    [region],
  )
  // only while the Nearby list is open; opening a different view starts it clear again
  const linkedTarget = panel !== 'nearby' || !linked ? null : linked === PROJECT_LINK ? PROJECT_LINK : (() => {
    const row = highlights.find((h) => h.n === linked)
    return row ? linkTarget(row) : null
  })()

  const [download, setDownload] = useState<{ urls: string[]; documentType: string } | null>(null)

  // ── data ───────────────────────────────────────────────
  useEffect(() => {
    let alive = true
    fetch(project.datasetUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Layout data ${r.status}`)
        return r.json() as Promise<LayoutDataset>
      })
      .then((d) => alive && setData(project.layoutOnly ? toLayoutOnly(d) : project.satelliteGround ? toSatelliteView(d) : d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Failed to load layout'))
    if (project.regionUrl) {
      fetch(project.regionUrl)
        .then((r) => (r.ok ? (r.json() as Promise<RegionDataset>) : null))
        .then((d) => {
          if (!alive || !d) return
          setRegion(d)
          // the map backdrop (highways, lakes) is only seen in the regional views: fetch it after the layout
          if (d.baseUrl)
            return fetch(d.baseUrl, { priority: 'low' })
              .then((r) => (r.ok ? (r.json() as Promise<RegionBase>) : null))
              .then((b) => alive && b && setRegionBase(b))
        })
        .catch(() => undefined) // regional views are optional
    }
    return () => {
      alive = false
    }
  }, [project.datasetUrl, project.regionUrl, project.layoutOnly, project.satelliteGround])

  const plotById = useMemo(() => new Map((data?.plots ?? []).map((p) => [p.id, p])), [data])
  // Projects without an inventory show no Sold / Booked / Available status at all
  const hasStatus = Boolean(project.inventory)
  const statusOf = useCallback(
    (id: string): PlotStatus | null => (project.inventory ? resolvePlotStatus(id, project.inventory) : null),
    [project.inventory]
  )
  const ventureName = useCallback((key: string) => project.ventures.find((v) => v.key === key)?.name ?? key, [project.ventures])
  const ventureBoxes = useMemo(() => {
    const m = new Map<string, ReturnType<typeof bboxOf>>()
    if (!data) return m
    m.set('all', bboxOf(data.plots))
    for (const v of project.ventures) m.set(v.key, bboxOf(data.plots.filter((p) => p.v === v.key)))
    return m
  }, [data, project.ventures])

  const scopePlots = useMemo(() => (data ? (venture === 'all' ? data.plots : data.plots.filter((p) => p.v === venture)) : []), [data, venture])
  const counts = useMemo(() => {
    const c = { available: 0, booked: 0, sold: 0, total: scopePlots.length }
    for (const p of scopePlots) {
      const st = statusOf(p.id)
      if (st) c[st]++
    }
    return c
  }, [scopePlots, statusOf])
  // All-available inventories (e.g. Arudra) hide Booked/Sold pills and sparse-only sticky pins.
  const hasBookedOrSold = counts.booked > 0 || counts.sold > 0
  const activeStatuses: PlotStatus[] = useMemo(
    () => (hasStatus ? (hasBookedOrSold ? ['available', 'booked', 'sold'] : ['available', 'sold']) : []),
    [hasStatus, hasBookedOrSold],
  )

  // ── scene lifecycle ────────────────────────────────────
  useEffect(() => {
    if (!data || !containerRef.current || !canvasRef.current) return
    let scene: LayoutScene
    try {
      scene = new LayoutScene(
        containerRef.current,
        canvasRef.current,
        data,
        {
          onHover: (id, x, y) => setHover(id ? { id, x, y } : null),
          onSelect: (id) => {
            if (!id) return
            setSelectedId(id)
            setPanel(null)
          },
          onAzimuth: (deg) => {
            if (compassRef.current) compassRef.current.style.transform = `rotate(${deg}deg)`
          },
          onReady: () => setReady(true),
          onContextLost: () => setContextLost(true),
        },
        { quality: detectQuality(), reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, satellite: project.satelliteGround }
      )
    } catch (e) {
      const message = e instanceof Error ? e.message : 'WebGL is not available on this device'
      queueMicrotask(() => setError(message))
      return
    }
    sceneRef.current = scene
    const vv1 = project.ventures[0]?.key
    const b = (vv1 && ventureBoxes.get(vv1)) || ventureBoxes.get('all')
    if (b) scene.intro(b.x0, b.y0, b.x1, b.y1)
    return () => {
      scene.dispose()
      sceneRef.current = null
    }
    // ventureBoxes derives from data; the scene is rebuilt only for a new dataset or after a GPU reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sceneKey])

  useEffect(() => {
    if (ready && region) sceneRef.current?.setRegion(region)
  }, [ready, region, sceneKey])

  useEffect(() => {
    if (ready && region && regionBase) sceneRef.current?.setRegionBase(regionBase)
  }, [ready, region, regionBase, sceneKey])

  // Keep the 3D framing (and the available-plot pins) inside the area not covered by the menus
  useEffect(() => {
    const root = containerRef.current
    if (!ready || !root) return
    const measure = () => {
      const scene = sceneRef.current
      if (!scene) return
      const box = root.getBoundingClientRect()
      const el = (k: string) => {
        const e = root.querySelector<HTMLElement>(`[data-inset="${k}"]`)
        if (!e || getComputedStyle(e).display === 'none') return null
        return e.getBoundingClientRect()
      }
      const top = el('top'), right = el('right'), bottom = el('bottom'), sheet = el('sheet')
      // phone layout: the tool dock sits on the right edge (on desktop it is a small bottom bar)
      const tools = bottom ? el('tools') : null
      // the top bar is a full-width strip; its real height is its content
      const topBottom = top ? Math.max(...[...root.querySelectorAll<HTMLElement>('[data-inset="top"] [data-ui-chrome]')].map((c) => c.getBoundingClientRect().bottom), top.top) : box.top
      // an open card/panel also covers the map: bottom sheet on phones, left column on desktop
      const sheetBottom = bottom && sheet ? box.bottom - sheet.top + 6 : 0
      const sheetLeft = !bottom && sheet ? sheet.right - box.left + 8 : 0
      scene.setInsets({
        top: topBottom - box.top + 6,
        right: right ? box.right - right.left + 8 : tools ? box.right - tools.left + 6 : 0,
        bottom: Math.max(bottom ? box.bottom - bottom.top + 6 : 0, sheetBottom),
        left: sheetLeft,
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    const top = root.querySelector('[data-inset="top"]')
    if (top) ro.observe(top)
    const sheetEl = root.querySelector('[data-inset="sheet"]')
    if (sheetEl) ro.observe(sheetEl)
    return () => ro.disconnect()
    // re-measure when a card/panel opens or closes; this runs before the selection effect below,
    // so the camera frames the plot in the space left visible by the card
  }, [ready, sceneKey, selectedId, panel])

  // Regional views fly in after the effect above has measured their panel (and again on a rebuilt
  // scene); once the user is back on the site, an old request is never replayed
  useEffect(() => {
    if (ready && modeRequest && modeRequest.mode === sceneMode) sceneRef.current?.setMode(modeRequest.mode)
  }, [ready, modeRequest, sceneMode])

  // ── plot colours ───────────────────────────────────────
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !data || !ready) return
    const typeColor = new Map((project.plotTypes ?? []).map((t) => [t.key, t.color]))
    const typeGroup = new Map((project.plotTypes ?? []).map((t) => [t.key, t.group]))
    const visuals: PlotVisual[] = data.plots.map((p) => {
      if (typeColor.size) {
        const c = typeColor.get(p.cat) ?? NEUTRAL_PLOT_COLOR
        return { color: c, ink: inkFor(c), dimmed: groupFilter !== 'all' && typeGroup.get(p.cat) !== groupFilter }
      }
      const st = statusOf(p.id)
      if (!st) return { color: NEUTRAL_PLOT_COLOR, ink: inkFor(NEUTRAL_PLOT_COLOR), dimmed: false }
      // Available plots are always highlighted, whichever colour mode is active
      const color = colorMode === 'status' || st === 'available' ? STATUS_COLORS[st] : CATEGORY_COLORS[p.cat as PlotCategory]
      return { color, ink: inkFor(color), dimmed: statusFilter !== 'all' && st !== statusFilter }
    })
    scene.setVisuals(visuals)
  }, [data, ready, colorMode, statusFilter, groupFilter, statusOf, sceneKey, project.plotTypes])

  // ── selection ──────────────────────────────────────────
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready) return
    scene.setSelected(selectedId)
    if (selectedId) {
      if (scene.getMode() !== 'site') scene.setMode('site', false)
      scene.flyToPlot(selectedId)
    }
  }, [selectedId, ready, sceneKey])

  // ── labels & pins (crisp HTML, positioned and decluttered by the engine each frame) ──
  const availablePlots = useMemo(() => (data ? data.plots.filter((p) => statusOf(p.id) === 'available') : []), [data, statusOf])
  const availablePins = useMemo(() => (hasBookedOrSold ? availablePlots : []), [hasBookedOrSold, availablePlots])
  const annotationAnchors = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>()
    if (!data) return m
    for (const a of project.annotations) {
      if (a.venture) {
        const b = ventureBoxes.get(a.venture)
        if (b && Number.isFinite(b.x0)) m.set(a.id, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 })
      } else if (a.lat != null && a.lon != null && data.geo) {
        m.set(a.id, latLonToWorld(data.geo, a.lat, a.lon))
      }
    }
    return m
  }, [data, project.annotations, ventureBoxes])
  const contextLabels: ContextLabel[] = useMemo(() => (data?.context ? [...data.context.places, ...data.context.amenities] : []), [data])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready || !data) return
    const items: OverlayItem[] = []
    const ref = (k: string) => overlayEls.get(k)
    if (sceneMode === 'site') {
      if (showLabels) {
        for (const a of project.annotations) {
          const el = ref(`a:${a.id}`)
          const at = annotationAnchors.get(a.id)
          if (!el || !at) continue
          const priority = a.kind === 'venture' ? 90 : a.kind === 'amenity' ? 70 : a.kind === 'direction' ? 60 : 55
          items.push({ el, x: at.x, y: at.y, lift: a.kind === 'venture' ? 18 : 6, priority, hideNear: a.kind === 'venture' ? 160 : undefined })
        }
        contextLabels.forEach((l, i) => {
          const el = ref(`c:${i}`)
          if (el) items.push({ el, x: l.x, y: l.y, lift: 4, priority: PLACE_PRIORITY[l.k] ?? 35, hideNear: 120 })
        })
      }
      for (const p of availablePins) {
        const el = ref(`p:${p.id}`)
        if (!el) continue
        const c = centreOf(p)
        // always on screen from any zoom (only hidden up close, where the green plot shows its own number)
        items.push({ el, x: c.x, y: c.y, lift: 3, priority: 100, hideNear: 480, sticky: true })
      }
    } else if (region) {
      // small screens have no room for every label at once: there only the picked place stays forced on
      const roomy = typeof window === 'undefined' || (window.innerWidth >= 640 && window.innerHeight >= 600)
      const pin = (key: string, lat: number, lon: number, priority: number, lift = 0, alwaysWanted = false) => {
        const always = alwaysWanted && (roomy || priority >= 200)
        const el = ref(key)
        if (!el) return
        const at = scene.latLonToData(lat, lon)
        items.push({ el, x: at.x, y: at.y, lift, priority, nudge: true, always })
      }
      // the project's label is always on the map (in Nearby it sits right on the spot, so the line can point at it)
      pin('r:project', region.project.lat, region.project.lon, 250, 0, sceneMode === 'nearby')
      // ORR and RRR named on all four sides of each ring (its north, east, south and west points), in Nearby and in ORR & RRR
      const orrPts = (region.orr.lines ?? []).flat() as [number, number][]
      ringSides(orrPts).forEach((p, k) => pin(`r:nb-orr:${k}`, p[0], p[1], 160, 0, true))
      const rrrPts = [...(region.rrr.lines?.map((r) => r.l) ?? region.rrr.north ?? []), ...(region.rrr.southIndicative ? [region.rrr.southIndicative] : [])].flat() as [number, number][]
      ringSides(rrrPts).forEach((p, k) => pin(`r:nb-rrr:${k}`, p[0], p[1], 160, 0, true))
      if (sceneMode === 'nearby') {
        // badge at the middle of the gold triangle (average of its corners); not forced on, so when
        // zoomed out (or on a small screen) it gives way to the project label instead of covering it
        const gold = goldCentre(region)
        if (gold) pin('r:gold', gold[0], gold[1], 240)
        // the ORR exits closest to the project
        region.landmarks.forEach((l, i) => NEARBY_EXITS.test(l.n) && pin(`r:exit:${i}`, l.lat, l.lon, 170, 0, true))
      }
      // only the place picked in the Nearby list gets a pin (and its line); the map starts clear
      if (sceneMode === 'nearby') region.landmarks.forEach((l, i) => l.n === linkedTarget && pin(`r:lm:${i}`, l.lat, l.lon, 300, 0, true))
      if (sceneMode === 'rings') {
        region.cities.forEach((c, i) => pin(`r:city:${i}`, c.lat, c.lon, c.k === 'city' ? 110 : 60))
        const [oLat, oLon] = region.orr.nearest ?? [17.2183, 78.3823] // older files: Vian Valley's nearest ORR point
        pin('r:orr', oLat, oLon, 150)
        const n = rrrMain(region)
        if (n) pin('r:rrr', n[Math.floor(n.length / 2)][0], n[Math.floor(n.length / 2)][1], 140)
        const s = region.rrr.southIndicative
        if (s?.length) pin('r:rrr-s', s[Math.floor(s.length / 2)][0], s[Math.floor(s.length / 2)][1], 130)
      }
    }
    scene.setOverlay(items)
  }, [ready, data, region, sceneMode, showLabels, availablePins, project.annotations, annotationAnchors, contextLabels, sceneKey, overlayEls, linkedTarget])

  // ── actions ────────────────────────────────────────────
  const toSite = useCallback(() => {
    const scene = sceneRef.current
    if (scene && scene.getMode() !== 'site') scene.setMode('site', false)
    setSceneMode('site')
  }, [])

  const goVenture = useCallback(
    (key: string) => {
      setVenture(key)
      toSite()
      const b = ventureBoxes.get(key)
      if (b && sceneRef.current) sceneRef.current.flyToBox(b.x0, b.y0, b.x1, b.y1, { polar: 0.7 })
    },
    [ventureBoxes, toSite]
  )

  const onMenu = (key: MenuKey) => {
    const scene = sceneRef.current
    setLinked(null)
    setMenu(key)
    setHover(null)
    if (key === 'aerial') {
      setPanel(null)
      setSelectedId(null)
      const b = ventureBoxes.get(venture) ?? ventureBoxes.get('all')
      setSceneMode('site')
      if (b && scene) scene.aerialTour(b.x0, b.y0, b.x1, b.y1)
      return
    }
    if (key === 'nearby' || key === 'rings') {
      setSelectedId(null)
      setPanel(key)
      const mode: SceneMode = key === 'nearby' ? 'nearby' : 'rings'
      setSceneMode(mode)
      setModeRequest({ mode })
      return
    }
    // plot / project details live on the site view
    if (sceneMode !== 'site') {
      toSite()
      const b = ventureBoxes.get(venture) ?? ventureBoxes.get('all')
      if (b && scene) scene.flyToBox(b.x0, b.y0, b.x1, b.y1, { polar: 0.7 })
    }
    if (key === 'project') setSelectedId(null)
    setPanel(key)
  }

  const results = useMemo(() => {
    const q = query.trim().toUpperCase().replace(/^0+(?=\d)/, '')
    if (!q || !data) return []
    return data.plots
      .filter((p) => (venture === 'all' || p.v === venture) && p.n.toUpperCase().replace(/^0+(?=\d)/, '').startsWith(q))
      .sort((a, b) => a.n.length - b.n.length || a.n.localeCompare(b.n, undefined, { numeric: true }))
      .slice(0, 8)
  }, [query, data, venture])

  const selectPlot = (id: string) => {
    setSelectedId(id)
    setSearchOpen(false)
    setPanel(null)
    setMenu('plot')
    setSceneMode('site')
  }

  const restart3D = () => {
    setContextLost(false)
    setReady(false)
    setSceneMode('site')
    setSceneKey((k) => k + 1)
  }

  const selected = selectedId ? plotById.get(selectedId) ?? null : null
  const priceHref = selected && shabadPlotHref(
    project.slug, selected.n, project.plotTypes?.find(type => type.key === selected.cat)?.group,
  )
  const selectedStatus = selected ? statusOf(selected.id) : null
  const hovered = hover ? plotById.get(hover.id) ?? null : null
  const details = selected ? project.plotDetails?.[selected.id] : undefined
  const selectedLatLon = selected && data?.geo ? worldToLatLon(data.geo, centreOf(selected).x, centreOf(selected).y) : null
  const hasBrochure = (project.brochureUrls?.length ?? 0) > 0


  const typeCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of data?.plots ?? []) m.set(p.cat, (m.get(p.cat) ?? 0) + 1)
    return m
  }, [data])
  const legend: Array<{ key: string; label: string; color: string; group?: string; sub?: string }> =
    project.plotTypes
      ? Object.values(
          // types of the same group and colour (the four Available sizes) share one legend row
          project.plotTypes.reduce<Record<string, { key: string; label: string; color: string; group: string; sub?: string; n: number; parts: string[] }>>((acc, t) => {
            const k = `${t.group}|${t.color}`
            const row = (acc[k] ??= { key: k, label: t.label, color: t.color, group: t.group, n: 0, parts: [] })
            row.n += typeCounts.get(t.key) ?? 0
            row.parts.push(t.label)
            return acc
          }, {})
        ).map((r) => ({
          key: r.key,
          // Counts appear once the plot data has loaded; before that they would all read 0,
          // which is also what the server-rendered page (and a search engine's first look) showed.
          label: `${r.parts.length > 1 ? `${r.group} plots` : r.label}${data ? ` (${r.n})` : ''}`,
          sub: r.parts.length > 1 ? r.parts.join(', ') : undefined,
          color: r.color,
          group: r.group,
        }))
      : colorMode === 'status'
      ? activeStatuses.map((k) => ({ key: k, label: `${STATUS_LABELS[k]}${data ? ` (${counts[k]})` : ''}`, color: STATUS_COLORS[k] }))
      : (Object.keys(CATEGORY_COLORS) as PlotCategory[]).map((k) => ({ key: k, label: CATEGORY_LABELS[k], color: CATEGORY_COLORS[k] }))

  // a picked place that is off screen: zoom out to frame it together with the project
  useEffect(() => {
    if (panel !== 'nearby' || !linkedTarget || !region) return
    const t = setTimeout(() => {
      const scene = sceneRef.current
      const pin = document.querySelector<HTMLElement>(`[data-lm="${CSS.escape(linkedTarget)}"]`)
      if (!scene || !pin?.parentElement || pin.parentElement.style.visibility !== 'hidden') return
      const lm = region.landmarks.find((l) => l.n === linkedTarget)
      if (!lm) return
      const a = scene.latLonToData(region.project.lat, region.project.lon)
      const b = scene.latLonToData(lm.lat, lm.lon)
      const pad = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 0.25
      scene.flyToBox(Math.min(a.x, b.x) - pad, Math.min(a.y, b.y) - pad, Math.max(a.x, b.x) + pad, Math.max(a.y, b.y) + pad, { polar: scene.polarAngle })
    }, 600) // after the overlay has placed the new pin, so only a pin that is really off screen moves the map
    return () => clearTimeout(t)
  }, [linkedTarget, panel, region])

  const setRef = (key: string) => (el: HTMLDivElement | null) => {
    if (el) overlayEls.set(key, el)
    else overlayEls.delete(key)
  }
  const drawerCls = `absolute inset-x-3 ${ABOVE_STRIP} z-40 max-h-[58dvh] overflow-y-auto overscroll-contain rounded-3xl p-5 desk:inset-x-auto desk:bottom-auto desk:left-4 desk:top-24 desk:max-h-[calc(100dvh-7.5rem)] desk:w-80 ${GLASS}`
  // the regional views are about the map: their panels stay shorter on phones
  const regionDrawerCls = drawerCls.replace('max-h-[58dvh]', 'max-h-[40dvh]')
  // the Nearby list is wider on large screens so names are not cut off (tablets keep the narrow panel and more map)
  const nearbyDrawerCls = regionDrawerCls.replace('desk:w-80', 'desk:w-80 lg:w-[28rem]')
  // Nearby / ORR & RRR need the project's regional data (scripts/layout3d/generic/region.py)
  const menuItems = project.regionUrl ? MENU : MENU.filter((m) => m.key !== 'nearby' && m.key !== 'rings')
  const showPlotPanel = panel === 'plot' && !selected
  const showSoldCard = Boolean(selected && selectedStatus && selectedStatus !== 'available')
  // no-status projects: every plot opens its details card
  const showPlotCard = Boolean(selected && (selectedStatus === 'available' || !hasStatus))

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#dce8ef] select-none text-slate-100">
      <canvas ref={canvasRef} key={sceneKey} className="absolute inset-0 h-full w-full touch-none outline-none" />

      {/* ───────────── Labels & pins ───────────── */}
      <div className="pointer-events-none absolute inset-0">
        {project.annotations.map((a) => (
          <div key={a.id} ref={setRef(`a:${a.id}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
            {a.kind === 'venture' ? (
              <div className="flex flex-col items-center">
                <div className="rounded-xl border border-amber-300/50 bg-slate-950/85 px-3 py-1.5 text-center shadow-lg backdrop-blur">
                  <div className="whitespace-nowrap text-[13px] font-extrabold tracking-wide text-white">{a.label}</div>
                  {a.sublabel && <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-300">{a.sublabel}</div>}
                </div>
                <div className="h-5 w-px bg-amber-300/80" />
                <div className="h-2 w-2 rounded-full bg-amber-300 ring-4 ring-amber-300/30" />
              </div>
            ) : a.kind === 'road' ? (
              /^100/.test(a.label) ? (
                <div className="pointer-events-none whitespace-nowrap rounded-xl border-[3px] border-slate-900 bg-white px-3 py-1.5 text-[13px] font-black tracking-wide text-slate-900 shadow-2xl desk:text-[16px]">
                  🛣️ 100 FT ROAD <span className="text-[10px] font-bold text-slate-600 desk:text-[11px]">(existing 66 ft)</span>
                </div>
              ) : (
                <div
                  className="pointer-events-none whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-black desk:px-2.5 desk:py-1 desk:text-[13px] tracking-wide text-white shadow-xl ring-2 ring-white"
                  style={{ background: /^60/.test(a.label) ? '#ea580c' : /^40/.test(a.label) ? '#7c3aed' : /bridge/.test(a.label) ? '#0f766e' : '#2563eb' }}
                >
                  🛣️ {a.label}
                </div>
              )
            ) : (
              <div className="flex flex-col items-center">
                <div
                  className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold shadow-md ${
                    a.kind === 'amenity' ? 'bg-rose-600 text-white' : a.kind === 'direction' ? 'bg-white/95 text-slate-800' : 'bg-amber-300 text-slate-900'
                  }`}
                >
                  {a.kind === 'direction' && <Navigation className="mr-1 inline h-3 w-3 -translate-y-px" />}
                  {a.label}
                  {a.sublabel && <span className="ml-1 font-medium opacity-80">· {a.sublabel}</span>}
                </div>
                <div className="h-2.5 w-px bg-slate-900/50" />
              </div>
            )}
          </div>
        ))}
        {contextLabels.map((l, i) => (
          <div key={`c${i}`} ref={setRef(`c:${i}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
            <div
              className={`whitespace-nowrap rounded-md px-1.5 py-0.5 font-bold shadow-sm ${
                l.k === 'town'
                  ? 'bg-white/90 text-[13px] text-slate-900'
                  : l.k === 'village' || l.k === 'hamlet' || l.k === 'suburb'
                    ? 'bg-white/75 text-[11px] text-slate-700'
                    : 'bg-sky-100/95 text-[11px] text-sky-900'
              }`}
            >
              {l.n}
            </div>
          </div>
        ))}
        {availablePins.map((p) => (
          <div key={p.id} ref={setRef(`p:${p.id}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
            <button type="button" onClick={() => selectPlot(p.id)} className="pointer-events-auto flex flex-col items-center p-1 in-data-[far=true]:p-0.5" aria-label={`Available plot ${p.n}`}>
              <span className="rounded-lg bg-emerald-500 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-lg ring-2 ring-white in-data-[far=true]:rounded-md in-data-[far=true]:px-1.5 in-data-[far=true]:py-0 in-data-[far=true]:text-[10px] in-data-[far=true]:ring-1">
                {p.n}
              </span>
              <span className="relative mt-0.5 flex h-2.5 w-2.5 in-data-[far=true]:h-2 in-data-[far=true]:w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
              </span>
            </button>
          </div>
        ))}

        {/* Regional pins */}
        {region && (
          <>
            <div ref={setRef('r:project')} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
              <div data-lm={PROJECT_LINK} data-lm-box className="whitespace-nowrap rounded-xl border border-amber-300/60 bg-slate-950/90 px-3 py-1.5 text-center shadow-xl">
                <div className="text-[13px] font-black text-white">{project.projectName}</div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">{project.location.split(',')[0]}</div>
              </div>
            </div>
            {goldCentre(region) && (
              <div ref={setRef('r:gold')} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                <div className="whitespace-nowrap rounded-xl border border-amber-300/60 bg-slate-950/90 px-3 py-1.5 text-center shadow-xl">
                  <div className="text-[13px] font-black text-white">Total 3600 Acres SEZ</div>
                </div>
              </div>
            )}
            {region.landmarks.map((l, i) => (
              <div key={l.n} ref={setRef(`r:lm:${i}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                {(() => {
                  const hue = landmarkHue(l.n, l.k)
                  return (
                    // Just a pin on the map; the name and time sit in the Nearby locations list, joined by a line.
                    <button
                      type="button"
                      data-lm={l.n}
                      onClick={() => setOpenHighlight({ n: l.n, sub: l.sub, k: l.k, min: l.min, bmin: l.bmin, points: l.points, pinned: true })}
                      className="pointer-events-auto flex touch-manipulation cursor-pointer flex-col items-center p-1.5 transition hover:scale-110"
                      aria-label={`${l.n}: show details`}
                    >
                      <span
                        className="grid h-9 w-9 place-items-center rounded-full border-2 border-white text-lg leading-none shadow-lg"
                        style={{ background: hue, boxShadow: `0 0 0 3px ${hue}55, 0 4px 14px rgba(0,0,0,.35)` }}
                        aria-hidden
                      >
                        {landmarkIcon(l.n, l.k)}
                      </span>
                      <span className="-mt-1 h-3 w-3 rotate-45 border-b-2 border-r-2 border-white" style={{ background: hue }} aria-hidden />
                    </button>
                  )
                })()}
              </div>
            ))}
            {region.labels?.map((b, i) => (
              <div key={b.text} ref={setRef(`r:lbl:${i}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                <div className="pointer-events-none rounded-2xl border-2 border-amber-300 bg-slate-950/90 px-3 py-1.5 text-center shadow-xl ring-2 ring-amber-300/40">
                  <div className="whitespace-nowrap text-[13px] font-black tracking-wide text-amber-300 desk:text-base">{b.text}</div>
                  {b.sub && <div className="whitespace-nowrap text-[9px] font-semibold uppercase tracking-widest text-white/80 desk:text-[10px]">{b.sub}</div>}
                </div>
              </div>
            ))}
            {region.cities.map((c, i) => (
              <div key={c.n} ref={setRef(`r:city:${i}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                <div className={`whitespace-nowrap rounded-md px-1.5 py-0.5 font-bold shadow ${c.k === 'city' ? 'bg-slate-900/90 text-[13px] text-white' : 'bg-white/85 text-[11px] text-slate-700'}`}>
                  {c.n}
                </div>
              </div>
            ))}
            <div ref={setRef('r:orr')} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
              <div className="whitespace-nowrap rounded-full bg-cyan-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-lg">ORR · {region.orr.aerialKm} km away</div>
            </div>
            <div ref={setRef('r:rrr')} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
              <div className="whitespace-nowrap rounded-full bg-orange-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-lg">
                RRR ({RRR_STATUS[region.rrr.lines?.[0]?.status ?? 'proposed']})
              </div>
            </div>
            {/* Nearby map: plain road names sitting on the lines */}
            {[0, 1, 2, 3].map((k) => (
              <React.Fragment key={`ring-${k}`}>
                <div ref={setRef(`r:nb-orr:${k}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                  <div className="pointer-events-none translate-y-1/2 whitespace-nowrap rounded-full border-2 border-white bg-cyan-600 px-3 py-0.5 text-xs font-black tracking-wider text-white shadow-lg">ORR</div>
                </div>
                <div ref={setRef(`r:nb-rrr:${k}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                  <div className="pointer-events-none translate-y-1/2 whitespace-nowrap rounded-full border-2 border-white bg-orange-600 px-3 py-0.5 text-xs font-black tracking-wider text-white shadow-lg">RRR</div>
                </div>
              </React.Fragment>
            ))}
            {region.landmarks.map((l, i) =>
              NEARBY_EXITS.test(l.n) ? (
                <div key={`exit-${l.n}`} ref={setRef(`r:exit:${i}`)} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                  <div className="pointer-events-none translate-y-1/2 whitespace-nowrap rounded-md border border-white bg-slate-900/90 px-2 py-0.5 text-[11px] font-extrabold text-cyan-300 shadow">
                    Exit {l.n.match(/Exit (\d+)/i)?.[1]}
                  </div>
                </div>
              ) : null,
            )}
            {region.rrr.southIndicative?.length ? (
              <div ref={setRef('r:rrr-s')} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 will-change-transform">
                <div className="whitespace-nowrap rounded-full border border-orange-500 bg-white/90 px-2.5 py-1 text-[11px] font-bold text-orange-700 shadow">RRR south · indicative</div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Hover tooltip (mouse only) */}
      {hovered && hover && hover.id !== selectedId && sceneMode === 'site' && (
        <div className={`pointer-events-none absolute z-20 rounded-lg px-3 py-2 text-xs ${GLASS}`} style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <div className="font-extrabold text-white">Plot {hovered.n}</div>
          {!hasStatus ? (
            <div className="mt-0.5 text-slate-300">
              {hovered.sz ? `${hovered.sz.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq. yds · ` : ''}tap for details
            </div>
          ) : statusOf(hovered.id) === 'available' ? (
            <div className="mt-1 flex items-center gap-1.5 font-semibold text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Available
              {project.plotDetails?.[hovered.id] && (
                <span className="text-slate-300">
                  · {project.plotDetails[hovered.id].sizeSqYds} sq. yds · {project.plotDetails[hovered.id].facing}
                </span>
              )}
            </div>
          ) : (
            <div className="mt-0.5 flex items-center gap-1.5 font-semibold" style={{ color: STATUS_COLORS[statusOf(hovered.id) ?? 'sold'] }}>
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[statusOf(hovered.id) ?? 'sold'] }} /> {STATUS_LABELS[statusOf(hovered.id) ?? 'sold']}
            </div>
          )}
        </div>
      )}

      {/* ───────────── Top bar ───────────── */}
      <div data-inset="top" className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-4 sm:pt-[max(1rem,env(safe-area-inset-top))]">
        {/* Brand badge: top right on desktop above the views menu */}
        <Link
          href="/"
          data-ui-chrome
          aria-label="Bhuwanta Developers — bhuwanta.com"
          className="pointer-events-auto absolute right-4 top-[max(1rem,env(safe-area-inset-top))] hidden items-center gap-2.5 rounded-2xl border border-amber-400/40 bg-slate-950/85 px-3 py-1.5 shadow-2xl shadow-black/40 backdrop-blur-xl transition hover:border-amber-400/70 hover:bg-slate-950/95 desk:flex"
        >
          <Image
            src={logoImg}
            alt=""
            width={36}
            height={36}
            priority
            className="h-9 w-9 shrink-0 rounded-full object-contain ring-1 ring-amber-400/50"
          />
          <span className="leading-tight">
            <span className="block text-xs font-extrabold tracking-[0.14em] text-amber-300">BHUWANTA</span>
            <span className="block text-[10px] font-medium text-slate-300">bhuwanta.com</span>
          </span>
        </Link>

        <div className="flex flex-wrap items-start gap-2 desk:pr-64">
          <div data-ui-chrome className={`pointer-events-auto flex items-center gap-2 rounded-2xl px-1.5 py-1.5 sm:gap-3 sm:px-3 sm:py-2 ${GLASS}`}>
            <Link href={backHref} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Back to project">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            {/* Compact brand badge inside the top-left pill on phones & short landscape screens */}
            <span aria-hidden className="h-6 w-px bg-white/15 desk:hidden" />
            <Link
              href="/"
              aria-label="Bhuwanta Developers — bhuwanta.com"
              className="flex shrink-0 items-center gap-2 pr-1.5 desk:hidden"
            >
              <Image
                src={logoImg}
                alt=""
                width={28}
                height={28}
                priority
                className="h-7 w-7 shrink-0 rounded-full object-contain ring-1 ring-amber-400/50"
              />
              <span className="leading-tight">
                <span className="block text-[11px] font-extrabold tracking-[0.12em] text-amber-300">BHUWANTA</span>
                <span className="block text-[9px] font-medium text-slate-300 [@media(max-height:500px)]:hidden">bhuwanta.com</span>
              </span>
            </Link>
            <span aria-hidden className="hidden h-6 w-px bg-white/15 sm:block [@media(max-height:500px)]:hidden desk:hidden" />
            <div className="hidden leading-tight sm:block [@media(max-height:500px)]:hidden">
              <div className="text-sm font-extrabold tracking-wide">{project.projectName}</div>
              <div className="text-[11px] text-slate-400">{project.location}</div>
            </div>
          </div>

          {project.ventures.length > 1 && (
          <div data-ui-chrome className={`pointer-events-auto flex min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1 sm:max-w-none ${GLASS}`}>
            {[{ key: 'all', shortName: 'All' }, ...project.ventures].map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => goVenture(v.key)}
                className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition ${venture === v.key ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:bg-white/10'}`}
              >
                {v.shortName}
              </button>
            ))}
          </div>
          )}

          {/* On phones the Shabad filter chips wrap below search. Their backdrop
              creates a stacking context that can cover the first result. */}
          <div data-ui-chrome className={`pointer-events-auto relative w-full sm:w-64 [@media(max-height:500px)]:w-44 ${project.slug === 'collaborate-county' ? 'z-10' : ''}`}>
            <div className={`flex items-center gap-2 rounded-2xl px-3 py-2 ${GLASS}`}>
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                value={query}
                inputMode="numeric"
                enterKeyHint="search"
                onChange={(e) => {
                  setQuery(e.target.value.replace(/[^\d]/g, ''))
                  setSearchOpen(true)
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) {
                    selectPlot(results[0].id)
                    ;(e.target as HTMLInputElement).blur()
                  }
                  if (e.key === 'Escape') setSearchOpen(false)
                }}
                placeholder="Search plot number"
                className="w-full bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none sm:text-sm"
                aria-label="Search plot number"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="-m-1 p-1">
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              )}
            </div>
            {searchOpen && query && (
              <div className={`absolute mt-2 max-h-[45vh] w-full overflow-y-auto rounded-2xl ${GLASS}`}>
                {results.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-slate-400">No plot {query} {venture !== 'all' && `in ${ventureName(venture)}`}</div>
                ) : (
                  results.map((p) => (
                    <button key={p.id} type="button" onClick={() => selectPlot(p.id)} className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm hover:bg-white/10">
                      <span className="font-bold">Plot {p.n}</span>
                      <span className="flex items-center gap-2 text-[11px] text-slate-400">
                        {hasStatus ? ventureName(p.v) : p.sz ? `${p.sz} sq. yds` : ventureName(p.v)}
                        {hasStatus && <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[statusOf(p.id) ?? 'sold'] }} />}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {project.plotTypes && (
            <div data-ui-chrome className={`pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1 ${GLASS}`}>
              {(['Available', 'Mortgage', 'Commercial', 'Sold'] as const).map((g) => {
                const color = { Available: '#10b981', Mortgage: '#f2d21b', Commercial: '#a55fc4', Sold: '#ef4444' }[g]
                const n = project.plotTypes!.filter((t) => t.group === g).reduce((a, t) => a + (typeCounts.get(t.key) ?? 0), 0)
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroupFilter((f) => (f === g ? 'all' : g))}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-bold transition sm:px-2.5 sm:text-xs ${
                      groupFilter === g ? 'bg-white text-slate-950' : 'text-slate-200 hover:bg-white/10'
                    }`}
                    aria-pressed={groupFilter === g}
                  >
                    <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
                    {g} {data && <span className="tabular-nums opacity-70">{n}</span>}
                  </button>
                )
              })}
            </div>
          )}
          {hasStatus && (
          <div data-ui-chrome className={`pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1 ${GLASS}`}>
            {activeStatuses.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter((f) => (f === s ? 'all' : s))}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-bold transition sm:px-2.5 sm:text-xs ${
                  statusFilter === s ? 'bg-white text-slate-950' : 'text-slate-200 hover:bg-white/10'
                }`}
                aria-pressed={statusFilter === s}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[s] }} />
                {STATUS_LABELS[s]} {data && <span className="tabular-nums opacity-70">{counts[s]}</span>}
              </button>
            ))}
          </div>
          )}
        </div>
      </div>

      {/* ───────────── Main menu: one dropdown (top right on desktop, bottom left on phones) ───────────── */}
      {(['desk', 'phone'] as const).map((place) => (
        <nav
          key={place}
          data-ui-chrome
          data-inset={place === 'desk' ? 'right' : 'bottom'}
          aria-label="Layout views"
          className={
            place === 'desk'
              ? 'absolute right-4 top-[max(5rem,calc(env(safe-area-inset-top)+4rem))] z-30 hidden w-64 desk:block'
              : // above the bottom sheets (z-40), so the list that opens upwards is never hidden behind them
                'absolute left-3 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[45] w-60 desk:hidden'
          }
        >
          <ViewDropdown opensUp={place === 'phone'} items={menuItems} active={menu}>
            {(close) => (
              <>
                {/* The current view is already on the dropdown button, so the list leaves it out. */}
                {menuItems.map((m, i) =>
                  menu === m.key ? null : (
                    <MenuPill key={m.key} n={i + 1} label={m.label} color={m.color} onClick={() => { close(); onMenu(m.key) }} />
                  ),
                )}
                <MenuPill n={menuItems.length + 1} label="View in Google Maps" color="#6366f1" href={project.googleMapsUrl} onClick={close} />
                {hasBrochure && (
                  <MenuPill
                    icon={<Download className="h-3.5 w-3.5" />}
                    label="Download Brochure"
                    color="#3b82f6"
                    onClick={() => { close(); setDownload({ urls: project.brochureUrls ?? [], documentType: 'Brochure' }) }}
                  />
                )}
              </>
            )}
          </ViewDropdown>
        </nav>
      ))}

      {/* ───────────── Tools ───────────── */}
      <div
        data-ui-chrome
        data-inset="tools"
        className={`absolute right-[max(0.75rem,env(safe-area-inset-right))] top-1/2 z-30 flex -translate-y-1/2 flex-col gap-1 rounded-2xl p-1.5 desk:bottom-[max(0.75rem,env(safe-area-inset-bottom))] desk:right-20 desk:top-auto desk:translate-y-0 desk:flex-row ${GLASS}`}
      >
        <ToolButton label="Top view" onClick={() => sceneRef.current?.topView()} icon={<Square className="h-4 w-4" />} />
        {hasStatus && hasBookedOrSold && (
          <ToolButton
            label={colorMode === 'status' ? 'Show plot types (brochure colours)' : 'Show availability (sold in red)'}
            active={colorMode === 'layout'}
            onClick={() => setColorMode((m) => (m === 'layout' ? 'status' : 'layout'))}
            icon={<Layers className="h-4 w-4" />}
          />
        )}
        <ToolButton
          label={showLabels ? 'Hide labels' : 'Show labels'}
          active={showLabels}
          onClick={() => setShowLabels((v) => !v)}
          icon={showLabels ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        />
        <span className="hidden desk:contents">
          <ToolButton label="Zoom in" onClick={() => sceneRef.current?.zoomBy(0.6)} icon={<ZoomIn className="h-4 w-4" />} />
          <ToolButton label="Zoom out" onClick={() => sceneRef.current?.zoomBy(1.6)} icon={<ZoomOut className="h-4 w-4" />} />
        </span>
      </div>

      {/* Legend: always visible on desktop, tap-to-open on phones */}
      {(hasStatus || project.plotTypes) && sceneMode === 'site' && !showPlotCard && !panel && (
        <div data-ui-chrome className={`absolute ${ABOVE_STRIP} left-[max(0.75rem,env(safe-area-inset-left))] z-20 flex flex-col items-start`}>
          <div className={`${legendOpen ? 'mb-2 block' : 'hidden'} rounded-2xl px-3 py-2.5 desk:mb-0 desk:block ${GLASS}`}>
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">{project.plotTypes ? 'Plot types' : colorMode === 'status' ? 'Availability' : 'Plot types'}</div>
            <div className={project.plotTypes ? 'grid gap-y-1' : 'grid grid-cols-2 gap-x-4 gap-y-1'}>
              {legend.map((l, i) => (
                <React.Fragment key={l.key}>
                  {l.group && l.group !== legend[i - 1]?.group && (
                    <div className="mt-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-300 first:mt-0">{l.group}</div>
                  )}
                  <div className="flex items-center gap-2 text-[11px] text-slate-200">
                    <span className="h-3 w-3 shrink-0 rounded-sm border border-black/30" style={{ background: l.color }} />
                    <span>
                      {l.label}
                      {l.sub && <span className="block text-[10px] text-slate-400">{l.sub}</span>}
                    </span>
                  </div>
                </React.Fragment>
              ))}
              {colorMode === 'layout' && !project.plotTypes && (
                <div className="flex items-center gap-2 text-[11px] text-slate-200">
                  <span className="h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white/80" />
                  Available now
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLegendOpen((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold desk:hidden ${GLASS}`}
            aria-expanded={legendOpen}
          >
            <span className="flex -space-x-1">
              {legend.slice(0, 3).map((l) => (
                <span key={l.key} className="h-2.5 w-2.5 rounded-full ring-1 ring-slate-900" style={{ background: l.color }} />
              ))}
            </span>
            Legend
          </button>
        </div>
      )}

      {/* Location highlight details */}
      {openHighlight && (
        <div
          data-ui-chrome
          className="absolute inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-[2px]"
          onClick={() => setOpenHighlight(null)}
          role="dialog"
          aria-modal="true"
          aria-label={openHighlight.n}
        >
          <div className={`w-full max-w-md rounded-3xl p-5 text-white shadow-2xl ${GLASS}`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <span className="shrink-0 text-2xl leading-none" aria-hidden>{landmarkIcon(openHighlight.n, openHighlight.k)}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">Location highlight</div>
                <h3 className="mt-0.5 text-lg font-extrabold leading-tight">{openHighlight.n}</h3>
                {openHighlight.sub && <div className="mt-0.5 text-xs text-slate-400">{openHighlight.sub}</div>}
              </div>
              <button
                type="button"
                onClick={() => setOpenHighlight(null)}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-lg leading-none hover:bg-white/20"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            {(openHighlight.bmin ?? openHighlight.min) != null && (
              <div className="mt-3 inline-block rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-300">
                ~{openHighlight.bmin ?? openHighlight.min} mins from the project
              </div>
            )}
            {openHighlight.points?.length ? (
              <ul className="mt-3 grid gap-2">
                {openHighlight.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2 text-sm text-slate-200">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> {pt}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      )}

      {/* Compass */}
      <button
        data-ui-chrome
        type="button"
        onClick={() => sceneRef.current?.resetNorth()}
        className={`absolute ${ABOVE_STRIP} right-[max(0.75rem,env(safe-area-inset-right))] z-20 grid h-12 w-12 place-items-center rounded-full desk:right-4 desk:h-14 desk:w-14 ${GLASS}`}
        aria-label="Reset to north"
        title="Reset to north"
      >
        <div ref={compassRef} className="relative h-9 w-9 desk:h-10 desk:w-10">
          <span className="absolute left-1/2 top-0 -translate-x-1/2 text-[10px] font-black text-rose-400">N</span>
          <span className="absolute left-1/2 top-3 h-3.5 w-0 -translate-x-1/2 border-x-[5px] border-b-[13px] border-x-transparent border-b-rose-500" />
          <span className="absolute bottom-0.5 left-1/2 h-3.5 w-0 -translate-x-1/2 border-x-[5px] border-t-[13px] border-x-transparent border-t-slate-300" />
        </div>
      </button>

      {/* Map data credit (required by the OpenStreetMap licence) */}
      {data?.context && (
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+2.75rem)] left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-white/70 px-1.5 py-0.5 text-[9px] text-slate-700 desk:bottom-[max(0.25rem,env(safe-area-inset-bottom))] desk:text-[10px]"
        >
          Map data {data.context.attribution}
          {project.satelliteGround && sceneMode === 'site' && ` · ${SATELLITE_CREDIT}`}
          {sceneMode !== 'site' && ' · drive times approx. (OSRM)'}
        </a>
      )}

      {/* ───────────── Panels ───────────── */}

      {/* Sold / booked plot: just the status, nothing more */}
      {showSoldCard && selected && selectedStatus && (
        <div data-ui-chrome data-inset="sheet" className={`absolute left-1/2 ${ABOVE_STRIP} z-40 -translate-x-1/2 desk:bottom-auto desk:left-4 desk:top-24 desk:translate-x-0`}>
          <div className={`flex items-center gap-3 rounded-2xl py-2.5 pl-4 pr-2 ${GLASS}`}>
            <span className="h-3 w-3 rounded-full" style={{ background: STATUS_COLORS[selectedStatus] }} />
            <span className="whitespace-nowrap text-base font-extrabold">
              Plot {selected.n} <span style={{ color: STATUS_COLORS[selectedStatus] }}>{selectedStatus === 'sold' ? 'Sold' : 'Booked'}</span>
            </span>
            <button type="button" onClick={() => setSelectedId(null)} className="rounded-full p-1.5 hover:bg-white/10" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Available plot: full details */}
      {showPlotCard && selected && (
        <aside data-ui-chrome data-inset="sheet" className={drawerCls}>
          <PanelHead kicker={ventureName(selected.v)} title={`Plot ${selected.n}`} onClose={() => setSelectedId(null)} />
          {hasStatus && (
            <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-extrabold text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Available
            </div>
          )}
          {priceHref && (
            <Link href={priceHref} prefetch={false}
              className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-amber-300 px-4 text-sm font-bold text-slate-950 hover:bg-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Check price for Plot {selected.n} →
            </Link>
          )}
          <dl className="mt-4 divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/5 text-sm">
            {details && (
              <>
                <Row k="Plot size">{details.sizeSqYds.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq. yds</Row>
                <Row k="Dimensions">{details.dimensions}</Row>
                <Row k="Facing">{details.facing}</Row>
                {(project.plotRoads?.[selected.id] ?? details.road) && <Row k="Road">{project.plotRoads?.[selected.id] ?? details.road}</Row>}
              </>
            )}
            {!details?.road && project.plotRoads?.[selected.id] && <Row k="Road width">{project.plotRoads[selected.id]}</Row>}
            {!details && selected.sz != null && <Row k="Plot size">{selected.sz.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq. yds</Row>}
            <Row k="Venture">{ventureName(selected.v)}</Row>
            {project.approvalBadge && <Row k="Approvals">{project.approvalBadge}</Row>}
          </dl>
          <div className="mt-4 grid gap-2">
            {selectedLatLon && (
              <a
                href={googleMapsLink(selectedLatLon.lat, selectedLatLon.lon)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-2xl border border-white/15 px-3 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <MapPin className="h-4 w-4" /> Open plot location in Google Maps
              </a>
            )}
          </div>
        </aside>
      )}

      {/* Plot details (no plot chosen yet): available plots */}
      {showPlotPanel && (
        <aside data-ui-chrome data-inset="sheet" className={drawerCls}>
          <PanelHead kicker="Plot details" title="Tap any plot" onClose={() => setPanel(null)} />
          <p className="mt-2 text-sm text-slate-300">
            {hasStatus
              ? 'Tap a plot on the map or search its number. Plots open for booking right now:'
              : 'Tap a plot on the map or search its number to see its size and ask for availability.'}
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {availablePlots.map((p) => (
              <button key={p.id} type="button" onClick={() => selectPlot(p.id)} className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-2 py-2 text-center hover:bg-emerald-500/25">
                <div className="text-sm font-extrabold text-emerald-300">{p.n}</div>
                <div className="text-[10px] text-slate-400">
                  {project.plotDetails?.[p.id] ? `${project.plotDetails[p.id].sizeSqYds} sq. yds · ${project.plotDetails[p.id].facing}` : project.ventures.find((v) => v.key === p.v)?.shortName}
                </div>
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Project details */}
      {panel === 'project' && !selected && (
        <aside data-ui-chrome data-inset="sheet" className={drawerCls}>
          <PanelHead kicker={project.location} title={project.projectName} onClose={() => setPanel(null)} />
          {project.images?.[0] && (
            // eslint-disable-next-line @next/next/no-img-element -- remote CMS image inside a client-only overlay
            <img src={sanityImageAtWidth(project.images[0], 640)} alt={project.projectName} className="mt-3 aspect-video w-full rounded-2xl object-cover" style={{ objectPosition: displayImagePosition(project.images[0]) }} />
          )}
          {project.approvalBadge && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> {project.approvalBadge} approved
            </div>
          )}
          {project.highlights && project.highlights.length > 0 && (
            <>
              <div className="mt-4 text-[10px] font-bold uppercase tracking-widest text-slate-400">Project highlights</div>
              <ul className="mt-2 grid gap-1.5">
                {project.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2 text-sm text-slate-200">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> {h}
                  </li>
                ))}
              </ul>
            </>
          )}
          <dl className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/5 text-sm">
            {project.ventures.map((v) => {
              const n = data?.plots.filter((p) => p.v === v.key).length ?? 0
              return (
                <Row key={v.key} k={v.name}>
                  <button type="button" className="font-bold text-amber-300 hover:underline" onClick={() => goVenture(v.key)}>
                    {n.toLocaleString('en-IN')} plots
                  </button>
                </Row>
              )
            })}
            <Row k="Total plots">{(data?.plots.length ?? 0).toLocaleString('en-IN')}</Row>
            {hasStatus && (
              <Row k="Available now">
                <span className="font-bold text-emerald-400">{counts.available}</span>
              </Row>
            )}
            <Row k="District">{project.district}</Row>
          </dl>
          <a
            href={project.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-amber-400 px-4 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-300"
          >
            <Navigation className="h-4 w-4" /> Get directions
          </a>
        </aside>
      )}

      {/* Nearby locations: project highlights + connectivity */}
      {panel === 'nearby' && (
        <aside data-ui-chrome data-inset="sheet" className={nearbyDrawerCls}>
          <PanelHead kicker={project.location} title="Nearby locations" onClose={() => setPanel(null)} />
          {region && (
            <>
              <div className="mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">Connectivity (by road, approx.)</div>
              <ul className="mt-2 divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/5">
                <li>
                  <button
                    type="button"
                    onClick={() => setLinked((cur) => (cur === PROJECT_LINK ? null : PROJECT_LINK))}
                    aria-pressed={linked === PROJECT_LINK}
                    data-hl={linked === PROJECT_LINK ? PROJECT_LINK : undefined}
                    data-hue="#fbbf24"
                    className="flex w-full items-center gap-3 border-l-4 px-3 py-2.5 text-left transition hover:brightness-125"
                    style={rowTheme('#fbbf24', linked === PROJECT_LINK)}
                    aria-label={`${project.projectName}: show on the map`}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-base leading-none" style={{ background: '#fbbf2440' }} aria-hidden>📍</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-amber-300">{project.projectName}</div>
                      <div className="truncate text-[11px] text-slate-400">The project</div>
                    </div>
                  </button>
                </li>
                {nearbySections.map((sec) => (
                  <React.Fragment key={sec.title}>
                    <li className="px-3 pb-1 pt-3 text-[10px] font-black uppercase tracking-widest" style={{ color: sec.hue }}>
                      {sec.title}
                    </li>
                    {sec.items.map((l) => (
                  <li key={l.n}>
                    <button
                      type="button"
                      // every row points at its place on the map (the pin opens the details);
                      // tapping the same row again clears the map
                      onClick={() => (linkTarget(l) ? setLinked((cur) => (cur === l.n ? null : l.n)) : setOpenHighlight(l))}
                      aria-pressed={linked === l.n}
                      data-hl={linked === l.n ? l.n : undefined}
                      data-target={linked === l.n ? linkTarget(l) ?? undefined : undefined}
                      data-hue={landmarkHue(l.n, l.k)}
                      // each row wears its map colour (ORR exits cyan, schools green, SEZs amber…)
                      className="flex w-full items-center gap-3 border-l-4 px-3 py-2.5 text-left transition hover:brightness-125"
                      style={rowTheme(landmarkHue(l.n, l.k), linked === l.n)}
                      aria-label={`${l.n}: show details`}
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-base leading-none" style={{ background: `${landmarkHue(l.n, l.k)}40` }} aria-hidden>
                        {landmarkIcon(l.n, l.k)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-sm font-bold leading-snug">{l.n}</div>
                        {l.sub && <div className="line-clamp-2 text-[11px] text-slate-400">{l.sub}</div>}
                      </div>
                      <div className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: `${landmarkHue(l.n, l.k)}33`, color: landmarkHue(l.n, l.k) }}>
                        ~{l.bmin ?? l.min} min
                      </div>
                    </button>
                  </li>
                    ))}
                  </React.Fragment>
                ))}
              </ul>
            </>
          )}
        </aside>
      )}

      {panel === 'nearby' && linked && <NearbyConnectors />}

      {/* ORR & RRR */}
      {panel === 'rings' && region && (
        <aside data-ui-chrome data-inset="sheet" className={regionDrawerCls}>
          <PanelHead kicker="Connectivity" title="ORR & RRR" onClose={() => setPanel(null)} />
          <div className="mt-4 grid gap-2">
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
              <span className="h-1.5 w-8 shrink-0 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]" />
              <div className="flex-1">
                <div className="text-sm font-bold">{region.orr.name}</div>
                <div className="text-[11px] text-slate-400">158 km expressway around Hyderabad</div>
              </div>
              <div className="text-right text-sm font-extrabold">{region.orr.aerialKm} km</div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
              <span className="h-1.5 w-8 shrink-0 rounded-full bg-orange-500 shadow-[0_0_10px_#f97316]" />
              <div className="flex-1">
                <div className="text-sm font-bold">{region.rrr.name}</div>
                <div className="text-[11px] text-slate-400">{region.rrr.sub ?? 'Proposed outer ring via Chevella & Shadnagar'}</div>
                {region.rrr.projectInside != null && (
                  <div className="mt-1 text-[11px] font-semibold text-orange-300">
                    {project.projectName} lies {region.rrr.projectInside ? 'inside' : 'outside'} the RRR loop
                  </div>
                )}
              </div>
              {region.rrr.nearestKm != null && <div className="text-right text-sm font-extrabold">{region.rrr.nearestKm} km</div>}
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
            {region.rrr.source
              ? 'Distances are aerial, to the nearest point of each ring. The RRR follows the proposed 100 m wide alignment in the HMDA government order (G.O.Ms.No.19, Jan 2026); the final alignment may change.'
              : region.rrr.southIndicative?.length
                ? 'ORR distance is aerial. The RRR northern alignment is as mapped; the dashed southern arc is indicative only, as its alignment is not final.'
                : 'ORR distance is aerial, to the nearest point of the ring. The RRR is shown only where its alignment is mapped.'}
          </p>
        </aside>
      )}

      {/* GPU reset (phones can drop the 3D context when the app is backgrounded) */}
      {contextLost && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-slate-950/80 p-6 text-center">
          <div>
            <div className="text-base font-bold">The 3D view was paused by your device</div>
            <button type="button" onClick={restart3D} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950">
              <RotateCcw className="h-4 w-4" /> Reload 3D view
            </button>
          </div>
        </div>
      )}

      {/* Loading / error */}
      {(!ready || error) && !contextLost && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-slate-950 p-6">
          <div className="text-center">
            {error ? (
              <>
                <div className="text-lg font-bold">Could not load the 3D layout</div>
                <div className="mt-1 text-sm text-slate-400">{error}</div>
                <a href={project.pdfLayoutUrl} className="mt-4 inline-block rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950">
                  Open layout PDF instead
                </a>
              </>
            ) : (
              <>
                <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
                <div className="mt-4 text-sm font-semibold tracking-wide text-slate-300">Building {project.projectName} in 3D…</div>
              </>
            )}
          </div>
        </div>
      )}

      {download && (
        // The 3D page lives outside the public layout; this scope gives the popup the site theme
        // (gold buttons, title styles) without adding a box: `contents` renders no element.
        <div className="public-site contents">
          <DownloadPopup isOpen onClose={() => setDownload(null)} urls={download.urls} projectName={project.projectName} documentType={download.documentType} />
        </div>
      )}
    </div>
  )
}

function PanelHead({ kicker, title, onClose }: { kicker: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">{kicker}</div>
        <div className="mt-0.5 text-2xl font-black">{title}</div>
      </div>
      <button type="button" onClick={onClose} className="-m-1 rounded-full p-2 hover:bg-white/10" aria-label="Close">
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <dt className="text-slate-400">{k}</dt>
      <dd className="text-right font-semibold text-slate-100">{children}</dd>
    </div>
  )
}

interface MenuItemProps {
  n?: number
  icon?: React.ReactNode
  label: string
  color: string
  active?: boolean
  onClick?: () => void
  href?: string
}

/** Desktop menu row, styled after the reference: numbered badge + label, active row glows blue. */
function MenuPill({ n, icon, label, color, active, onClick, href }: MenuItemProps) {
  const cls = `flex w-full items-center gap-3 rounded-full border px-2.5 py-2 text-left text-sm font-bold transition ${
    active
      ? 'border-blue-300/60 bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-900/40'
      : 'border-white/10 bg-slate-950/75 text-slate-100 backdrop-blur-xl hover:bg-slate-900/90'
  }`
  const inner = (
    <>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black text-white" style={{ background: active ? 'rgba(255,255,255,0.25)' : color }}>
        {icon ?? n}
      </span>
      <span className="truncate">{label}</span>
    </>
  )
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls} onClick={onClick}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls} aria-pressed={active}>
      {inner}
    </button>
  )
}

/**
 * Lines with arrows at both ends, joining each map pin to its row in the Nearby locations list.
 * Redrawn every frame while the list is open, since the camera and the list both move.
 */
function NearbyConnectors() {
  const [lines, setLines] = useState<Array<{ d: string; hue: string }>>([])
  useEffect(() => {
    let last = ''
    let frame = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const parts: Array<{ d: string; hue: string }> = []
      document.querySelectorAll<HTMLElement>('[data-hl]').forEach((row) => {
        const name = row.dataset.target ?? row.dataset.hl
        const pin = Array.from(document.querySelectorAll<HTMLElement>('[data-lm]')).find((el) => el.dataset.lm === name)
        const holder = pin?.parentElement
        if (!pin || !holder || holder.style.visibility === 'hidden') return
        // only rows scrolled into view inside the list get a line
        const list = row.closest('aside')?.getBoundingClientRect()
        const r = row.getBoundingClientRect()
        const cy = (r.top + r.bottom) / 2
        if (!list || cy < list.top + 8 || cy > list.bottom - 8) return
        const pr = pin.getBoundingClientRect()
        const box = pin.hasAttribute('data-lm-box')
        const px = (pr.left + pr.right) / 2
        const py = box ? (pr.top + pr.bottom) / 2 : pr.top + 20 // a label's centre, or the pin's round head
        // leave the list from the side facing the pin
        let rx: number, ry: number
        if (px > list.right) [rx, ry] = [list.right + 2, cy]
        else if (px < list.left) [rx, ry] = [list.left - 2, cy]
        else if (py < list.top) [rx, ry] = [(r.left + r.right) / 2, list.top - 2]
        else return
        const hue = row.dataset.hue ?? '#94a3b8'
        const mx = (rx + px) / 2
        // stop at the edge of the pin's head so the arrowhead shows beside it, not under it
        const sideways = Math.abs(rx - px) > Math.abs(ry - py)
        const gapX = box ? pr.width / 2 + 6 : 21
        const gapY = box ? pr.height / 2 + 6 : 21
        const ex = sideways ? px + (rx < px ? -gapX : gapX) : px
        const ey = sideways ? py : py + (ry < py ? -gapY : gapY)
        const d = sideways ? `M${rx},${ry} C${mx},${ry} ${mx},${ey} ${ex},${ey}` : `M${rx},${ry} C${rx},${(ry + ey) / 2} ${ex},${(ry + ey) / 2} ${ex},${ey}`
        parts.push({ d, hue })
      })
      const key = JSON.stringify(parts)
      if (key !== last) {
        last = key
        setLines(parts)
      }
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])
  // Black line and arrowheads (as asked), with a thin white edge so they read on any part of the map.
  return (
    <svg className="pointer-events-none fixed inset-0 z-[35] h-full w-full" aria-hidden>
      <defs>
        {lines.map((l, i) => (
          <marker key={i} id={`nb-arrow-${i}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse" markerUnits="strokeWidth">
            <path d="M0,0 L10,5 L0,10 z" fill="#000000" stroke="#ffffff" strokeWidth="1.2" />
          </marker>
        ))}
      </defs>
      {lines.map((l, i) => (
        <g key={i}>
          <path d={l.d} fill="none" stroke="#ffffff" strokeWidth={6} strokeLinecap="round" opacity={0.95} />
          <path d={l.d} fill="none" stroke="#000000" strokeWidth={3.5} strokeLinecap="round" markerStart={`url(#nb-arrow-${i})`} markerEnd={`url(#nb-arrow-${i})`} />
        </g>
      ))}
    </svg>
  )
}

/** The views menu as one dropdown: shows the current view, opens the full list on tap. */
function ViewDropdown({
  items,
  active,
  opensUp,
  children,
}: {
  items: Array<{ key: MenuKey; label: string; color: string }>
  active: MenuKey
  opensUp?: boolean
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const index = Math.max(0, items.findIndex((m) => m.key === active))
  const current = items[index]
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className="flex min-h-11 w-full items-center gap-3 rounded-full border border-blue-300/60 bg-gradient-to-b from-blue-500 to-blue-600 px-2.5 py-2 text-left text-sm font-bold text-white shadow-lg shadow-blue-900/40"
      >
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/25 text-xs font-black">{index + 1}</span>
        <span className="min-w-0 flex-1 truncate">{current?.label ?? 'Views'}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className={`absolute inset-x-0 z-40 flex flex-col gap-2 ${opensUp ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
          {children(close)}
        </div>
      )}
    </div>
  )
}

function ToolButton({ label, icon, onClick, active }: { label: string; icon: React.ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-10 w-10 place-items-center rounded-xl transition desk:h-9 desk:w-9 ${active ? 'bg-amber-400 text-slate-950' : 'text-slate-200 hover:bg-white/10'}`}
    >
      {icon}
    </button>
  )
}
