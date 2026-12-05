import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Regression guard for the 3D layout dataset generated from the brochure PDF
// (scripts/layout3d). If the PDF is re-exported, these checks catch misread or
// missing plot numbers before they reach the live 3D viewer.

const data = JSON.parse(readFileSync(new URL('../public/data/layouts/vian-valley-shabad.json', import.meta.url), 'utf8'))
const config = readFileSync(new URL('../src/data/projects3d/vianValley.ts', import.meta.url), 'utf8')

// Numbers the brochure itself skips (the strip runs 638 → 640)
const KNOWN_GAPS = { VV1: [639] }
const EXPECTED = { VV1: { max: 1342, count: 1341 }, VV2: { max: 240, count: 240 }, JC: { max: 107, count: 107 } }

test('every venture has a complete, unique plot sequence', () => {
  for (const [venture, exp] of Object.entries(EXPECTED)) {
    const nums = data.plots.filter((p) => p.v === venture).map((p) => Number(p.n))
    assert.equal(nums.length, exp.count, `${venture} plot count`)
    assert.equal(new Set(nums).size, nums.length, `${venture} has duplicate plot numbers`)
    const have = new Set(nums)
    const missing = []
    for (let i = 1; i <= exp.max; i++) if (!have.has(i)) missing.push(i)
    assert.deepEqual(missing, KNOWN_GAPS[venture] ?? [], `${venture} missing plots`)
  }
  assert.equal(new Set(data.plots.map((p) => p.id)).size, data.plots.length, 'plot ids are unique')
})

test('plot number glyphs spell the plot number', () => {
  for (const p of data.plots) {
    const spelled = p.g.map((g) => g[0]).join('')
    assert.equal(Number(spelled), Number(p.n), `glyphs of ${p.id} read "${spelled}"`)
    for (const [d, x, y, s] of p.g) {
      assert.ok(data.digits[d], `digit template "${d}" exists`)
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && s > 0.3 && s < 3, `glyph transform of ${p.id}`)
    }
  }
})

test('plot polygons are valid and contain their numbers', () => {
  const inside = (ring, x, y) => {
    let hit = false
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  for (const p of data.plots) {
    assert.ok(p.p.length >= 6 && p.p.length % 2 === 0, `${p.id} ring`)
    assert.ok(p.a > 10 && p.a < 2000, `${p.id} area ${p.a}`)
    const [, x, y] = p.g[Math.floor(p.g.length / 2)]
    assert.ok(inside(p.p, x, y), `${p.id} number sits inside its plot`)
  }
})

test('inventory in the project config refers to real plots', () => {
  const ids = new Set(data.plots.map((p) => p.id))
  const block = config.slice(config.indexOf('inventory:'), config.indexOf('defaultStatus'))
  const listed = [...block.matchAll(/'((?:VV1|VV2|JC)-\d+)'/g)].map((m) => m[1])
  assert.ok(listed.length > 0, 'inventory lists plots')
  for (const id of listed) assert.ok(ids.has(id), `inventory plot ${id} exists in the layout`)
})

test('every available plot has sales details, and details only describe real plots', () => {
  const ids = new Set(data.plots.map((p) => p.id))
  const inv = config.slice(config.indexOf('available:'), config.indexOf('booked:'))
  const available = [...inv.matchAll(/'((?:VV1|VV2|JC)-\d+)'/g)].map((m) => m[1])
  const detailsBlock = config.slice(config.indexOf('plotDetails:'), config.indexOf('annotations:'))
  const detailed = [...detailsBlock.matchAll(/'((?:VV1|VV2|JC)-\d+)':\s*\{([^}]*)\}/g)]
  const detailIds = detailed.map((m) => m[1])
  for (const id of available) assert.ok(detailIds.includes(id), `available plot ${id} has details`)
  for (const [, id, body] of detailed) {
    assert.ok(ids.has(id), `details for ${id} refer to a real plot`)
    assert.match(body, /facing: '(East|West|North|South|North-East|North-West|South-East|South-West)'/, `${id} facing`)
    assert.match(body, /sizeSqYds: \d+(\.\d+)?/, `${id} size`)
  }
})

test('regional dataset has the ORR ring and landmarks with drive data', () => {
  const region = JSON.parse(readFileSync(new URL('../public/data/layouts/vian-valley-region.json', import.meta.url), 'utf8'))
  const orrPoints = region.orr.lines.reduce((n, l) => n + l.length, 0)
  assert.ok(orrPoints > 100, 'ORR geometry present')
  assert.ok(region.rrr.lines.length === 2 && region.rrr.lines.every((l) => l.l.length > 50), 'RRR northern and southern parts present')
  for (const l of region.landmarks) assert.ok(l.km > 0 && l.min > 0, `${l.n} has distance and time`)
})

// Projects built with the generic pipeline (scripts/layout3d/generic): every plot number from 1 to N,
// drawn inside its own plot, with sizes (where printed) that agree with the drawn plot area.
const GENERIC = [
  { file: 'tjr-township.json', key: 'TJR', count: 585 },
  { file: 's-v-kanaka-maple-homes.json', key: 'MH', count: 297 },
  { file: 'rpl-county.json', key: 'RPL', count: 146 },
  // Arudra's brochure is a schematic illustration: the big corner / mortgage plots are drawn up to ~25% over their printed size
  { file: 'arudra.json', key: 'ARD', count: 154, tol: 0.27 },
  // Collaborate County: the layout prints plot 1 as 01/A and 01/B; the brochure counts it once, so it is one plot (1..296)
  { file: 'collaborate-county.json', key: 'CC', count: 296, tol: 0.2, suffixed: ['1A', '1B'] },
]
for (const proj of GENERIC) {
  test(`${proj.key}: complete numbering, numbers inside their plots, plausible sizes`, () => {
    const d = JSON.parse(readFileSync(new URL(`../public/data/layouts/${proj.file}`, import.meta.url), 'utf8'))
    const sfx = proj.suffixed ?? []
    for (const x of sfx) assert.ok(d.plots.some((p) => p.n === x), `${x} present`)
    const nums = d.plots.filter((p) => !sfx.includes(p.n)).map((p) => Number(p.n))
    if (sfx.length) nums.push(...sfx.map((x) => parseInt(x, 10)).slice(0, 1))   // the split plot counts once
    assert.equal(new Set(nums).size, nums.length, 'no duplicate numbers')
    assert.equal(new Set(d.plots.map((p) => p.n)).size, d.plots.length, 'no duplicate plot labels')
    const missing = []
    for (let i = 1; i <= proj.count; i++) if (!nums.includes(i)) missing.push(i)
    assert.deepEqual(missing, [], 'no missing numbers')
    assert.equal(Math.max(...nums), proj.count, 'nothing above the last plot number')
    const area = (r) => {
      let s = 0
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1]
      return Math.abs(s / 2)
    }
    const inside = (ring, x, y) => {
      let hit = false
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
      }
      return hit
    }
    const ratios = []
    for (const p of d.plots) {
      assert.equal(p.id, `${proj.key}-${p.n}`)
      assert.equal(p.g.map((g) => g[0]).join(''), p.n, `glyphs of ${p.id}`)
      const [, x, y] = p.g[Math.floor(p.g.length / 2)]
      assert.ok(inside(p.p, x, y), `${p.id} number sits inside its plot`)
      if (p.sz) ratios.push({ id: p.id, r: p.sz / area(p.p) })
    }
    // sizes agree with drawn areas (same sq.yd-per-unit ratio across the layout, within 20%)
    const med = ratios.map((x) => x.r).sort((a, b) => a - b)[Math.floor(ratios.length / 2)]
    for (const { id, r } of ratios) assert.ok(Math.abs(r / med - 1) < (proj.tol ?? 0.2), `${id} size matches its drawn area`)
  })
}

test('ARD: context roads do not intersect plots and internal roads stay split per parcel', () => {
  const d = JSON.parse(readFileSync(new URL('../public/data/layouts/arudra.json', import.meta.url), 'utf8'))
  const inside = (ring, x, y) => {
    let hit = false
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  const segsCross = (ax, ay, bx, by, cx, cy, dx, dy) => {
    const ccw = (px, py, qx, qy, rx, ry) => (qy - py) * (rx - qx) - (qx - px) * (ry - qy)
    const d1 = ccw(cx, cy, dx, dy, ax, ay), d2 = ccw(cx, cy, dx, dy, bx, by)
    const d3 = ccw(ax, ay, bx, by, cx, cy), d4 = ccw(ax, ay, bx, by, dx, dy)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  }
  const polysOverlap = (a, b) => {
    for (let i = 0; i < a.length; i += 2) if (inside(b, a[i], a[i + 1])) return true
    for (let i = 0; i < b.length; i += 2) if (inside(a, b[i], b[i + 1])) return true
    for (let i = 0; i < a.length; i += 2) {
      const i2 = (i + 2) % a.length
      for (let j = 0; j < b.length; j += 2) {
        const j2 = (j + 2) % b.length
        if (segsCross(a[i], a[i + 1], a[i2], a[i2 + 1], b[j], b[j + 1], b[j2], b[j2 + 1])) return true
      }
    }
    return false
  }
  for (const p of d.plots) {
    for (const r of d.context?.roads ?? []) {
      assert.ok(!polysOverlap(p.p, r.o), `${p.id} must not overlap context road`)
    }
  }
  const minVertexDist = (ringA, ringB) => {
    let best = Infinity
    for (let i = 0; i < ringA.length; i += 2) {
      for (let j = 0; j < ringB.length; j += 2) {
        const d = Math.hypot(ringA[i] - ringB[j], ringA[i + 1] - ringB[j + 1])
        if (d < best) best = d
      }
    }
    return best
  }
  const westPlots = d.plots.filter((p) => Number(p.n) <= 41)
  const eastPlots = d.plots.filter((p) => Number(p.n) > 41)
  for (const r of d.roads) {
    const nearWest = westPlots.some((p) => polysOverlap(r.o, p.p) || minVertexDist(r.o, p.p) < 5)
    const nearEast = eastPlots.some((p) => polysOverlap(r.o, p.p) || minVertexDist(r.o, p.p) < 5)
    assert.ok(!(nearWest && nearEast), 'internal road must not bridge west and east parcels across the road')
  }
})

// Regional views built with scripts/layout3d/generic/region.py: one closed ORR ring, the RRR only where it
// is mapped, and a driving route from the project to every landmark.
const toM = ([lat, lon]) => [(lon - 78.4) * 111320 * Math.cos((17.4 * Math.PI) / 180), (lat - 17.4) * 110574]
const dist = (a, b) => {
  const p = toM(a), q = toM(b)
  return Math.hypot(p[0] - q[0], p[1] - q[1])
}
const segDist = (p, a, b) => {
  const [px, py] = toM(p), [ax, ay] = toM(a), [bx, by] = toM(b)
  const dx = bx - ax, dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}
const lineKm = (l) => l.slice(1).reduce((s, p, i) => s + dist(l[i], p), 0) / 1000

for (const slug of ['rpl-county', 'arudra', 'collaborate-county']) {
  test(`${slug}: regional views (closed ORR ring, mapped RRR, a route to every landmark)`, () => {
    const r = JSON.parse(readFileSync(new URL(`../public/data/layouts/${slug}-region.json`, import.meta.url), 'utf8'))
    const ring = r.orr.lines[0]
    assert.ok(dist(ring[0], ring[ring.length - 1]) < 1, 'ORR ring is closed')
    const km = lineKm(ring)
    assert.ok(km > 150 && km < 166, `ORR ring is ${km.toFixed(1)} km`)
    const start = [r.project.lat, r.project.lon]
    const toRing = (p) => Math.min(...ring.slice(1).map((q, i) => segDist(p, ring[i], q)))
    assert.ok(Math.abs(toRing(start) / 1000 - r.orr.aerialKm) < 0.6, `ORR aerial distance ${r.orr.aerialKm} km`)
    assert.ok(toRing(r.orr.nearest) < 50, 'nearest ORR point lies on the ring')
    assert.ok(Array.isArray(r.rrr.lines) && r.rrr.lines.length > 0, 'RRR section present')
    if (r.rrr.source) {
      // the official alignment: northern + southern parts form one closed loop around the ORR, and the project's position is known
      assert.equal(r.rrr.lines.length, 2, 'northern and southern parts')
      const [n, s2] = r.rrr.lines
      assert.ok(dist(n.l[0], s2.l[s2.l.length - 1]) < 50 && dist(n.l[n.l.length - 1], s2.l[0]) < 50, 'the two parts are joined into a closed loop')
      assert.equal(typeof r.rrr.projectInside, 'boolean', 'inside / outside known')
      assert.ok(r.rrr.nearestKm > 0, 'distance to the alignment known')
    }
    assert.ok(r.landmarks.length >= 5, 'landmarks present')
    for (const l of r.landmarks) {
      assert.ok(l.km > 0 && l.min > 0, `${l.n} has distance and time`)
      assert.ok(l.route && l.route.length > 1, `${l.n} has a route`)
      assert.ok(dist(l.route[0], start) < 5, `${l.n}: route starts at the project`)
      assert.ok(dist(l.route[l.route.length - 1], [l.lat, l.lon]) < 5, `${l.n}: route ends at the landmark`)
      const routeKm = lineKm(l.route)
      assert.ok(routeKm <= l.km * 1.05 + 0.3 && routeKm >= l.km * 0.85 - 0.3, `${l.n}: drawn route ${routeKm.toFixed(1)} km vs ${l.km} km`)
      assert.ok(l.km >= dist(start, [l.lat, l.lon]) / 1000, `${l.n}: road distance is at least the aerial distance`)
    }
    assert.ok(r.baseUrl, 'map backdrop linked')
  })
}

test('regional map backdrop: highways and lakes inside the Hyderabad region', () => {
  const b = JSON.parse(readFileSync(new URL('../public/data/layouts/hyderabad-region-base.json', import.meta.url), 'utf8'))
  for (const cls of ['motorway', 'trunk', 'primary']) {
    assert.ok(b.roads[cls].length > 50, `${cls} roads present`)
    for (const l of b.roads[cls]) {
      assert.ok(l.length >= 4 && l.length % 2 === 0, `${cls} line is a flat lat/lon list`)
      for (let i = 0; i < l.length; i += 2) assert.ok(l[i] > 16.6 && l[i] < 18.1 && l[i + 1] > 77.7 && l[i + 1] < 79.2, `${cls} point inside the region`)
    }
  }
  assert.ok(b.water.length > 20, 'lakes present')
})

// "Show on website" switch on each Sanity project entry: every public query must honour it,
// otherwise a hidden project would leak through one of the pages.
test('every public project query filters out entries switched off in Sanity', () => {
  const src = readFileSync(new URL('../src/lib/sanity.ts', import.meta.url), 'utf8')
  const bot = readFileSync(new URL('../src/lib/whatsapp/sanity.ts', import.meta.url), 'utf8')
  for (const [name, text] of [['sanity.ts', src], ['whatsapp/sanity.ts', bot]]) {
    const uses = [...text.matchAll(/projectEntries\[([^\]]*)\]/g)].map((m) => m[1])
    assert.ok(uses.length > 0, `${name} reads projectEntries`)
    for (const filter of uses) {
      if (filter.includes('isActive == false')) continue // the hidden-projects lookup itself
      assert.ok(filter.includes('coalesce(isActive, true)'), `${name}: projectEntries[${filter}] ignores the Show on website switch`)
    }
  }
})

test('arudra and collaborate-county landmarks include detailed highlight points', () => {
  for (const [slug, minLandmarks] of [['arudra', 13], ['collaborate-county', 11]]) {
    const region = JSON.parse(readFileSync(new URL(`../public/data/layouts/${slug}-region.json`, import.meta.url), 'utf8'))
    assert.ok(region.landmarks.length >= minLandmarks, `${slug} keeps its brochure landmarks (${region.landmarks.length} >= ${minLandmarks})`)
    for (const lm of region.landmarks) {
      assert.ok(Array.isArray(lm.points) && lm.points.length >= 2, `${slug} -> ${lm.n} should have >= 2 highlight points`)
      for (const pt of lm.points) {
        assert.equal(typeof pt, 'string', `${slug} -> ${lm.n} point is a string`)
        assert.ok(pt.trim().length >= 10, `${slug} -> ${lm.n} point should not be trivial`)
      }
    }
  }
})

test('arudra inventory marks all plots available with no booked or sold units', () => {
  const other = readFileSync(new URL('../src/data/projects3d/otherProjects.ts', import.meta.url), 'utf8')
  const start = other.indexOf("slug: 'arudra'")
  assert.ok(start >= 0, 'arudra entry exists in otherProjects.ts')
  const end = other.indexOf("slug: 'collaborate-county'", start)
  const arudraBlock = other.slice(start, end)
  assert.match(arudraBlock, /inventory:\s*\{\s*available:\s*\[\s*\],\s*booked:\s*\[\s*\],\s*defaultStatus:\s*'available'\s*\}/)
})

test('every 3D layout project configures its own Google Maps project link', () => {
  const other = readFileSync(new URL('../src/data/projects3d/otherProjects.ts', import.meta.url), 'utf8')
  const vian = readFileSync(new URL('../src/data/projects3d/vianValley.ts', import.meta.url), 'utf8')
  const expected = [
    [other, 'tjr-township', 'https://maps.app.goo.gl/cb3cxGViRk7PY2Nk6'],
    [other, 'sv-kanaka-maple-homes', 'https://maps.app.goo.gl/44NdqNmcNEPn3e1q9'],
    [other, 'rpl-county', 'https://maps.app.goo.gl/goRyp7nBr8QkefEi8'],
    [other, 'arudra', 'https://maps.app.goo.gl/ugioWZV4F4p5QyXG8?g_st=awb'],
    [other, 'collaborate-county', 'https://maps.app.goo.gl/AMEVD9psdRcqU1iy7'],
    [vian, 'vian-vally', 'https://share.google/Q54VI4RLaeZfIb5gZ'],
  ]
  for (const [src, slug, url] of expected) {
    const start = src.indexOf(`slug: '${slug}'`)
    assert.ok(start >= 0, `${slug} exists`)
    const next = src.indexOf("slug: '", start + 10)
    const slice = next > 0 ? src.slice(start, next) : src.slice(start)
    assert.ok(slice.includes(`googleMapsUrl: '${url}'`), `${slug} points to ${url}`)
  }
})

// The 3D viewer draws each plot label one character at a time from the dataset's glyph set,
// so a label entry must be a single character that the glyph set has, and spell the plot number.
for (const file of ['vian-valley-shabad.json', ...GENERIC.map((p) => p.file)]) {
  test(`${file}: every plot label is drawable and spells its plot number`, () => {
    const d = JSON.parse(readFileSync(new URL(`../public/data/layouts/${file}`, import.meta.url), 'utf8'))
    const bad = []
    for (const p of d.plots) {
      const chars = p.g.map((g) => g[0])
      if (chars.some((c) => c.length !== 1 || !d.digits[c])) bad.push(`${p.n}: ${chars.join(',')}`)
      else if (chars.join('').replace(/^0+(?=.)/, '') !== p.n.replace(/^0+(?=.)/, '')) bad.push(`${p.n} spelled ${chars.join('')}`)
    }
    assert.deepEqual(bad, [])
  })
}
