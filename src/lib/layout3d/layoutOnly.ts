import type { LayoutDataset } from './types'

/** World units around the plots within which trees are kept (about 40 m): the boundary planting. */
const TREE_REACH = 28
/** World units of breathing room the camera and ground get around the plots. */
const MARGIN = 120
const CELL = 14

/**
 * Reduce a dataset to the layout itself: plots, internal roads, greens, markings and the trees
 * planted in or right beside it. Drops the OpenStreetMap surroundings (roads, houses, land use),
 * the traffic network, and every tree that is not close to a plot edge, then tightens `bounds` so
 * the camera, ground and lights frame just the layout.
 */
export function toLayoutOnly(data: LayoutDataset): LayoutDataset {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  // Points sampled along every plot outline, hashed into a grid, so "near the layout" follows its
  // real (often diagonal) footprint instead of its bounding box.
  const grid = new Map<string, Array<[number, number]>>()
  const key = (cx: number, cy: number) => `${cx},${cy}`
  const add = (x: number, y: number) => {
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL))
    const cell = grid.get(k)
    if (cell) cell.push([x, y])
    else grid.set(k, [[x, y]])
  }
  for (const p of data.plots) {
    const g = p.p
    const n = g.length / 2
    for (let i = 0; i < n; i++) {
      const ax = g[i * 2], ay = g[i * 2 + 1]
      const bx = g[((i + 1) % n) * 2], by = g[((i + 1) % n) * 2 + 1]
      if (ax < x0) x0 = ax
      if (ax > x1) x1 = ax
      if (ay < y0) y0 = ay
      if (ay > y1) y1 = ay
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6))
      for (let s = 0; s < steps; s++) add(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps)
    }
  }
  if (!Number.isFinite(x0)) return { ...data, context: undefined, traffic: undefined }
  const reach = Math.ceil(TREE_REACH / CELL)
  const near = (x: number, y: number) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL)
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const cell = grid.get(key(cx + i, cy + j))
        if (cell && cell.some(([px, py]) => Math.hypot(px - x, py - y) <= TREE_REACH)) return true
      }
    }
    return false
  }
  return {
    ...data,
    context: undefined,
    traffic: undefined,
    trees: data.trees.filter((t) => near(t[0], t[1])),
    bounds: [x0 - MARGIN, y0 - MARGIN, x1 + MARGIN, y1 + MARGIN],
  }
}

/**
 * For satellite-ground projects: the photo already shows the real houses and fields, so drop the
 * OpenStreetMap house boxes and every tree that is not planted in / beside the layout. Real roads,
 * place names and the traffic network stay.
 */
export function toSatelliteView(data: LayoutDataset): LayoutDataset {
  const trimmed = toLayoutOnly(data)
  return {
    ...data,
    trees: trimmed.trees,
    context: data.context ? { ...data.context, houses: [] } : data.context,
  }
}
