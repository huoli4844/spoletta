import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import type { CardRun, SharedRecord, TaskColumnProblem } from './api'
import {
  CRATE,
  TILE_X,
  TILE_Y,
  boxFaces,
  cylinder,
  groundPath,
  points,
  project,
  type Crate,
  type CrateKind,
  type Decor,
  type Drawable,
  type Machine,
  type Orb,
  type Pad,
  type Pt,
  type Scene,
  type Tube,
} from './factory'
import { pageHash } from './address'

// A task board's Factory view, drawing the floor factoryScene lays out
// (factory.ts) as one picture on sand: each column a pad its records stack
// up on as crates, a warehouse for one that rests; each flow moving a
// column's records on a machine, its runs going glowing as orbs in its glass
// chamber, a robot beside it for each at work and a person for each waiting
// for someone; glass tubes from pads to machines and on, records flowing
// through them while runs go, and a metal pipe round the back to an earlier
// column. Stuck records lie by their pad in red under a red beacon; a pad
// whose column tries records again soon has an amber one. A label over each
// pad and machine says what it holds and opens a small popover listing its
// records or runs; crates and orbs open their record. Status colours are the
// app's (--status-*), the rest the illustration's own palette; nothing moves
// for someone who asks for reduced motion.

// The illustration's palette: its outline, and each material's faces as a
// box shows them, top, lit side (+y) and shaded side (+x).
type Shades = readonly [string, string, string]
type P3 = [number, number, number]

const INK = '#3b2a1e'
const METAL: Shades = ['#cdb79a', '#a08a70', '#7a6550']
const DARK: Shades = ['#9b8569', '#77634d', '#5c4b39']
const SLAB: Shades = ['#b9a284', '#8d7860', '#6d5b47']
const HOT: Shades = ['#ffe1a0', '#ffb347', '#f08a1f']
const CYAN = '#5ef0e0'
const AMBER = '#ffb347'
const BEACON_AMBER = '#ffc23d'
const SAND = '#d89a5e'
const FONT = "'Avenir Next', 'Segoe UI', system-ui, sans-serif"

// Crates by how their record shows: glass blue in the pile, amber as its
// column tries it again soon, red as the board skips it (from the app's
// colour for failing), mint in a column that rests.
const FAILED = 'var(--status-failed)'
const CRATE_SHADES: Record<CrateKind, Shades> = {
  queued: ['#e6f3fa', '#b5d0e1', '#8fb0c6'],
  retrying: ['#ffdc8f', '#f0b85a', '#d0953b'],
  stuck: [
    `color-mix(in srgb, ${FAILED} 28%, #fff1ec)`,
    `color-mix(in srgb, ${FAILED} 50%, #f6b8a8)`,
    `color-mix(in srgb, ${FAILED} 55%, #b98a7a)`,
  ],
  resting: ['#dcf5e6', '#a9dcbf', '#86bea0'],
}

// The defs' ids, the same in every drawing: two drawings at once would
// share defs that are alike anyway.
const ID = {
  glow: 'tf-glow',
  soft: 'tf-soft',
  grain: 'tf-grain',
  dim: 'tf-dim',
  vignette: 'tf-vignette',
  puff: 'tf-puff',
  orbGlass: 'tf-orb-glass',
  orbRunning: 'tf-orb-running',
  orbWaiting: 'tf-orb-waiting',
  halo: (name: string) => `tf-halo-${name}`,
}
const url = (id: string) => `url(#${id})`

// The soft light around something glowing, by its colour's name.
const HALOS: Record<string, string> = {
  running: 'color-mix(in srgb, var(--status-running) 55%, #ffe08a)',
  waiting: 'color-mix(in srgb, var(--status-waiting) 55%, #ffb070)',
  failed: FAILED,
  amber: BEACON_AMBER,
  cyan: CYAN,
  violet: '#c79bff',
  c0: '#a6ece0',
  c1: '#d4b3f7',
  c2: '#f6c1d2',
  c3: '#f7e19a',
}

// A circle of radius r on the floor, as the ellipse it is drawn as.
const RX = TILE_X * Math.SQRT2
const RY = TILE_Y * Math.SQRT2

const proj = (p: P3): Pt => project(p[0], p[1], p[2])
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const range = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i)

// A seeded random number generator (mulberry32), so scenery drawn from a
// seed comes out the same every time.
function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const between = (r: () => number, a: number, b: number) => a + r() * (b - a)

// Whether whoever looks asks for reduced motion, as it changes.
const MOTION = '(prefers-reduced-motion: reduce)'
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const q = window.matchMedia?.(MOTION)
      q?.addEventListener('change', changed)
      return () => q?.removeEventListener('change', changed)
    },
    () => window.matchMedia?.(MOTION).matches ?? false,
    () => false,
  )
}

// A flat quad of world points, outlined.
function Face({ ps, fill, sw = 1.6, filter, opacity }: { ps: P3[]; fill: string; sw?: number; filter?: string; opacity?: number }) {
  return (
    <polygon
      points={points(ps.map(proj))}
      style={{ fill }}
      stroke={INK}
      strokeWidth={sw}
      strokeLinejoin="round"
      filter={filter}
      opacity={opacity}
    />
  )
}

// A box standing on the floor at height z, its three faces shown.
function Box({ x, y, z, w, d, h, c = METAL, sw = 1.6 }: { x: number; y: number; z: number; w: number; d: number; h: number; c?: Shades; sw?: number }) {
  const f = boxFaces(x, y, z, w, d, h)
  return (
    <g stroke={INK} strokeWidth={sw} strokeLinejoin="round">
      <polygon points={f.left} style={{ fill: c[1] }} />
      <polygon points={f.right} style={{ fill: c[2] }} />
      <polygon points={f.top} style={{ fill: c[0] }} />
    </g>
  )
}

// A standing cylinder, lit on its left, its top showing.
function Cyl({ x, y, z, r, h, c = METAL, sw = 1.6, filter }: { x: number; y: number; z: number; r: number; h: number; c?: Shades; sw?: number; filter?: string }) {
  const k = cylinder(x, y, z, r, h)
  return (
    <g filter={filter}>
      <path d={k.body} style={{ fill: c[1] }} />
      <path d={k.shade} style={{ fill: c[2] }} />
      <path d={k.body} fill="none" stroke={INK} strokeWidth={sw} />
      <ellipse cx={k.top.cx} cy={k.top.cy} rx={k.top.rx} ry={k.top.ry} style={{ fill: c[0] }} stroke={INK} strokeWidth={sw} />
    </g>
  )
}

// A chimney: a cylinder with a band near its top and a dark mouth.
function Chimney({ x, y, z, r, h }: { x: number; y: number; z: number; r: number; h: number }) {
  const [mx, my] = project(x, y, z + h)
  const band = cylinder(x, y, z + h * 0.68, r * 1.08, h * 0.12)
  return (
    <g>
      <Cyl x={x} y={y} z={z} r={r} h={h} />
      <path d={band.body} style={{ fill: DARK[1] }} stroke={INK} strokeWidth={1.2} />
      <path d={band.shade} style={{ fill: DARK[2] }} />
      <ellipse cx={mx} cy={my} rx={r * 0.62 * RX} ry={r * 0.62 * RY} fill="#3a2a1e" />
    </g>
  )
}

// The inside of a glass chamber, seen through its front: the far wall a
// little darker, and its floor. Drawn before what the chamber holds.
function GlassBack({ x, y, z, r, h }: { x: number; y: number; z: number; r: number; h: number }) {
  const k = cylinder(x, y, z, r, h)
  const [bx, by] = project(x, y, z)
  return (
    <g>
      <path d={k.body} fill="rgba(40, 90, 110, 0.22)" />
      <ellipse cx={bx} cy={by} rx={k.top.rx} ry={k.top.ry} fill="rgba(120, 180, 200, 0.28)" stroke={INK} strokeWidth={1} strokeOpacity={0.5} />
    </g>
  )
}

// The front of a glass chamber, over what it holds: tinted, with a long
// highlight down its lit side and a glint on its shaded one.
function GlassFront({ x, y, z, r, h, sw = 1.6 }: { x: number; y: number; z: number; r: number; h: number; sw?: number }) {
  const k = cylinder(x, y, z, r, h)
  const [bx, by] = project(x, y, z)
  const ty = k.top.cy
  const rx = r * RX
  const ry = r * RY
  return (
    <g>
      <path d={k.body} fill="rgba(205, 235, 250, 0.3)" stroke={INK} strokeWidth={sw} />
      <path
        d={`M${bx - rx * 0.55},${ty + ry * 0.8} L${bx - rx * 0.55},${by + ry * 0.8}`}
        stroke="#fff"
        strokeOpacity={0.7}
        strokeWidth={Math.max(2, r * 6)}
        strokeLinecap="round"
      />
      <path d={`M${bx + rx * 0.62},${ty + ry * 1.1} L${bx + rx * 0.62},${ty + (by - ty) * 0.45}`} stroke="#fff" strokeOpacity={0.45} strokeWidth={1.6} strokeLinecap="round" />
      <ellipse cx={k.top.cx} cy={ty} rx={k.top.rx} ry={k.top.ry} fill="rgba(225, 245, 255, 0.4)" stroke={INK} strokeWidth={sw} />
    </g>
  )
}

// A pipe through world points at height z: outlined, metal, a highlight
// along its top. Machines are plumbed with these.
function Pipe({ path, width = 7, color = METAL[1] }: { path: P3[]; width?: number; color?: string }) {
  const d = path.map((p, i) => (i === 0 ? 'M' : 'L') + proj(p).map((n) => n.toFixed(1)).join(',')).join(' ')
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke={INK} strokeWidth={width + 3} />
      <path d={d} stroke={color} strokeWidth={width} />
      <path d={d} stroke="#fff" strokeOpacity={0.35} strokeWidth={1.4} transform={`translate(0,${-width * 0.25})`} />
    </g>
  )
}

// The soft light around something glowing, a circle fading out.
function Halo({ cx, cy, r, color, className }: { cx: number; cy: number; r: number; color: string; className?: string }) {
  return <circle className={className} cx={cx} cy={cy} r={r} fill={url(ID.halo(color))} />
}

// A beacon on a post, its light blinking.
function Beacon({ x, y, z, color }: { x: number; y: number; z: number; color: 'amber' | 'failed' }) {
  const [bx, by] = project(x, y, z + 1.0)
  return (
    <g aria-hidden>
      <Cyl x={x} y={y} z={z} r={0.1} h={0.9} c={DARK} sw={1.2} />
      <Halo cx={bx} cy={by} r={22} color={color} className="task-factory-blink" />
      <circle cx={bx} cy={by} r={6.5} style={{ fill: HALOS[color] }} stroke={INK} strokeWidth={1.4} />
      <circle cx={bx - 2} cy={by - 2.2} r={1.8} fill="#fff" opacity={0.75} />
    </g>
  )
}

// Steam rising from a chimney's mouth: puffs rising and fading in turn, or
// a still plume without motion.
function Steam({ x, y, z, n = 4, still }: { x: number; y: number; z: number; n?: number; still: boolean }) {
  const [sx, sy] = project(x, y, z)
  return (
    <g aria-hidden pointerEvents="none">
      {range(n).map((i) =>
        still ? (
          <circle key={i} cx={sx + Math.sin(i * 1.3) * 8 + i * 5} cy={sy - 16 - i * 22} r={11 + i * 6} fill={url(ID.puff)} opacity={0.9 - i * 0.16} />
        ) : (
          <circle key={i} className="task-factory-puff" cx={sx} cy={sy - 12} r={15} fill={url(ID.puff)} style={{ animationDelay: `${(-i * 4) / n}s` }} />
        ),
      )}
    </g>
  )
}

// Something on the floor that opens what it stands for, by a click, Enter
// or Space, its title said on hover and to a screen reader.
function Hit({ label, className, onActivate, children }: { label: string; className: string; onActivate: () => void; children: ReactNode }) {
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onActivate()
    }
  }
  return (
    <g role="button" tabIndex={0} aria-label={label} className={className} onClick={onActivate} onKeyDown={keys}>
      <title>{label}</title>
      {children}
    </g>
  )
}

// Why the board skips a record as stuck, as its card says it short.
const STUCK_WHY: Record<NonNullable<CardRun['why']>, string> = {
  failed: 'its run failed',
  interrupted: 'its run was stopped',
  terminated: 'its run ended early',
  unmoved: 'its run left it here',
  rounds: 'it went round too often',
}

// When its column tries a record again, from what the board said as it
// was read.
function retryWords(run?: CardRun): string {
  const ms = run?.retryIn ?? 0
  if (ms <= 0) return 'trying again now'
  if (ms < 60_000) return 'trying again in under a minute'
  const m = Math.ceil(ms / 60_000)
  return m < 60 ? `trying again in ${m} min` : `trying again in ${Math.round(m / 60)} h`
}

// How a crate's record stands, said plainly: its state in the pile.
function crateStatus(c: Crate): string {
  switch (c.kind) {
    case 'stuck':
      return `stuck: ${STUCK_WHY[c.run?.why ?? 'failed']}`
    case 'retrying':
      return retryWords(c.run)
    case 'resting':
      return 'resting'
    default:
      return c.record.state || 'no state'
  }
}

const orbStatus = (o: Orb) => (o.waiting ? 'waiting for a person' : 'running')
const named = (key: string, title: string) => (title ? `${key}: ${title}` : key)

// A crate: a cube of side CRATE, a white frame inset on its top and a sheen
// down its lit side.
function CrateBox({ x, y, z, kind }: { x: number; y: number; z: number; kind: CrateKind }) {
  const s = CRATE
  const i = 0.17
  const t = z + s
  const [ax, ay] = project(x + 0.2, y + s, z + 0.16)
  const [bx, by] = project(x + 0.2, y + s, t - 0.16)
  return (
    <>
      <Box x={x} y={y} z={z} w={s} d={s} h={s} c={CRATE_SHADES[kind]} sw={1.4} />
      <polygon
        points={points([project(x + i, y + i, t), project(x + s - i, y + i, t), project(x + s - i, y + s - i, t), project(x + i, y + s - i, t)])}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.75}
        strokeWidth={1.3}
      />
      <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#fff" strokeOpacity={0.45} strokeWidth={2.2} strokeLinecap="round" />
    </>
  )
}

// A record's crate on its pad, opening the record.
function CrateItem({ crate, onOpen }: { crate: Crate; onOpen: (column: number, record: SharedRecord) => void }) {
  return (
    <Hit className="task-factory-crate" label={`${named(crate.key, crate.title)} · ${crateStatus(crate)}`} onActivate={() => onOpen(crate.column, crate.record)}>
      <CrateBox x={crate.x} y={crate.y} z={crate.z} kind={crate.kind} />
    </Hit>
  )
}

// A stuck record lying by its pad, tipped over; the last of a pad's row
// has a red beacon beside it.
function StuckCrate({ crate, beacon, onOpen }: { crate: Crate; beacon: boolean; onOpen: (column: number, record: SharedRecord) => void }) {
  const [cx, cy] = project(crate.x + CRATE / 2, crate.y + CRATE, crate.z)
  return (
    <g>
      <Hit className="task-factory-crate" label={`${named(crate.key, crate.title)} · ${crateStatus(crate)}`} onActivate={() => onOpen(crate.column, crate.record)}>
        <g transform={`rotate(-9 ${cx.toFixed(1)} ${cy.toFixed(1)})`}>
          <CrateBox x={crate.x} y={crate.y} z={crate.z} kind="stuck" />
        </g>
      </Hit>
      {beacon && <Beacon x={crate.x + CRATE + 0.4} y={crate.y + 0.35} z={crate.z} color="failed" />}
    </g>
  )
}

// The sand the floor stands on, filling the drawing: soft dune patches,
// pebbles, a fine grain, a ridge in front and a rise at the back.
function Ground({ x, y, width, height, seed }: { x: number; y: number; width: number; height: number; seed: number }) {
  const body = useMemo(() => {
    const r = seeded(seed * 7919 + 13)
    const area = width * height
    const patches = range(Math.round(clamp(area / 70_000, 10, 70))).map((i) => (
      <ellipse
        key={i}
        cx={between(r, x, x + width)}
        cy={between(r, y, y + height)}
        rx={between(r, 90, 280)}
        ry={between(r, 30, 90)}
        fill={['#cf8f55', '#e3aa6e', '#c9854c'][Math.floor(r() * 3)]}
        opacity={0.55}
      />
    ))
    const pebbles = range(Math.round(clamp(area / 4000, 120, 900))).map((i) => (
      <circle key={i} cx={between(r, x, x + width)} cy={between(r, y, y + height)} r={between(r, 0.8, 2.3)} fill="#9c6236" opacity={between(r, 0.25, 0.7)} />
    ))
    const f = (n: number) => n.toFixed(0)
    const bottom = y + height
    const ridge =
      `M${f(x)},${f(bottom - height * 0.14)} C${f(x + width * 0.08)},${f(bottom - height * 0.18)} ${f(x + width * 0.16)},${f(bottom - height * 0.1)} ` +
      `${f(x + width * 0.27)},${f(bottom - height * 0.13)} S${f(x + width * 0.4)},${f(bottom - height * 0.04)} ${f(x + width * 0.43)},${f(bottom)} L${f(x)},${f(bottom)} Z`
    const rise =
      `M${f(x + width * 0.62)},${f(y)} C${f(x + width * 0.7)},${f(y + height * 0.07)} ${f(x + width * 0.86)},${f(y + height * 0.03)} ` +
      `${f(x + width)},${f(y + height * 0.12)} L${f(x + width)},${f(y)} Z`
    return { patches, pebbles, ridge, rise }
  }, [x, y, width, height, seed])
  return (
    <g aria-hidden pointerEvents="none">
      <rect x={x} y={y} width={width} height={height} fill={SAND} />
      <g filter={url(ID.soft)}>{body.patches}</g>
      <path d={body.rise} fill="#e3aa6e" opacity={0.6} filter={url(ID.soft)} />
      {body.pebbles}
      <rect x={x} y={y} width={width} height={height} filter={url(ID.grain)} opacity={0.55} />
      <path d={body.ridge} fill="#c47f47" stroke="#8a5530" strokeWidth={2.5} />
    </g>
  )
}

// Scenery: a cluster of glowing crystals, a violet alien plant or a heap of
// rocks, each drawn from its seed.
const CRYSTALS: [string, string][] = [
  ['#a6ece0', '#6fc2b8'],
  ['#d4b3f7', '#a07ad6'],
  ['#f6c1d2', '#d58aa6'],
  ['#f7e19a', '#d6b25a'],
]

function Crystal({ sx, sy, h, wd, lean, c }: { sx: number; sy: number; h: number; wd: number; lean: number; c: [string, string] }) {
  const [a, b] = c
  const tip: Pt = [sx + lean, sy - h]
  const l: Pt = [sx - wd, sy - h * 0.1]
  const m: Pt = [sx + wd * 0.15, sy + wd * 0.3]
  const r: Pt = [sx + wd, sy - h * 0.08]
  const sl: Pt = [sx - wd * 0.9 + lean * 0.6, sy - h * 0.74]
  const sm: Pt = [sx + lean * 0.7 + wd * 0.1, sy - h * 0.78]
  const sr: Pt = [sx + wd * 0.9 + lean * 0.6, sy - h * 0.72]
  const poly = (ps: Pt[], fill: string, opacity?: number) => (
    <polygon points={points(ps)} fill={fill} fillOpacity={opacity} stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
  )
  return (
    <g>
      {poly([l, m, sm, sl], a)}
      {poly([m, r, sr, sm], b)}
      {poly([sl, sm, tip], '#fff', 0.6)}
      {poly([sm, sr, tip], b)}
      <line x1={l[0] + wd * 0.4} y1={l[1] - h * 0.08} x2={sl[0] + wd * 0.4} y2={sl[1] + h * 0.06} stroke="#fff" strokeOpacity={0.75} strokeWidth={2.2} strokeLinecap="round" />
    </g>
  )
}

function DecorView({ decor }: { decor: Decor }) {
  const [sx, sy] = project(decor.x, decor.y)
  const k = decor.scale
  const r = seeded(decor.seed)
  if (decor.kind === 'crystals') {
    const parts = range(7)
      .map(() => {
        const c = Math.floor(r() * CRYSTALS.length)
        return { dx: between(r, -48, 48) * k, dy: between(r, -8, 8) * k, h: between(r, 50, 190) * k, wd: between(r, 11, 24) * k, lean: between(r, -28, 28) * k, c }
      })
      .sort((p, q) => p.dy - q.dy)
    return (
      <g aria-hidden pointerEvents="none">
        <ellipse cx={sx} cy={sy + 6} rx={70 * k} ry={18 * k} fill="#5a2a10" opacity={0.22} filter={url(ID.soft)} />
        {parts.map((p, i) => (
          <g key={i}>
            <ellipse cx={sx + p.dx} cy={sy + p.dy - p.h * 0.4} rx={p.wd * 2.2} ry={p.h * 0.6} fill={url(ID.halo(`c${p.c}`))} opacity={0.6} />
            <Crystal sx={sx + p.dx} sy={sy + p.dy} h={p.h} wd={p.wd} lean={p.lean} c={CRYSTALS[p.c]} />
          </g>
        ))}
      </g>
    )
  }
  if (decor.kind === 'plant') {
    const stems = range(3 + Math.floor(r() * 3)).map(() => {
      const ex = sx + between(r, -30, 30) * k
      const ey = sy - between(r, 30, 75) * k
      const c1 = sx + between(r, -22, 22) * k
      return { d: `M${sx.toFixed(0)},${sy.toFixed(0)} Q${c1.toFixed(0)},${((sy + ey) / 2).toFixed(0)} ${ex.toFixed(0)},${ey.toFixed(0)}`, ex, ey }
    })
    return (
      <g aria-hidden pointerEvents="none">
        <ellipse cx={sx + 4} cy={sy + 2} rx={22 * k} ry={6 * k} fill="#5a2a10" opacity={0.2} filter={url(ID.soft)} />
        {stems.map((s, i) => (
          <g key={i} fill="none" strokeLinecap="round">
            <path d={s.d} stroke={INK} strokeWidth={7.5 * k} />
            <path d={s.d} stroke="#8a5cc9" strokeWidth={4.8 * k} />
          </g>
        ))}
        {stems.map((s, i) => (
          <g key={i}>
            <Halo cx={s.ex} cy={s.ey} r={16 * k} color="violet" className="task-factory-glimmer" />
            <circle cx={s.ex} cy={s.ey} r={5.5 * k} fill="#dcbcff" stroke={INK} strokeWidth={1.4} />
          </g>
        ))}
      </g>
    )
  }
  const stones = range(Math.round(10 + r() * 8))
    .map(() => ({ x: sx + between(r, -44, 44) * k, y: sy + between(r, -14, 14) * k, s: between(r, 5, 11) * k, c: ['#7d5a44', '#5e4232', '#8b6a52'][Math.floor(r() * 3)] }))
    .sort((p, q) => p.y - q.y)
  return (
    <g aria-hidden pointerEvents="none">
      <ellipse cx={sx} cy={sy + 8 * k} rx={54 * k} ry={14 * k} fill="#5a2a10" opacity={0.2} filter={url(ID.soft)} />
      {stones.map((s, i) => (
        <ellipse key={i} cx={s.x} cy={s.y - Math.max(0, 1 - Math.abs(s.x - sx) / (50 * k)) * 14 * k} rx={s.s} ry={s.s * 0.8} fill={s.c} stroke={INK} strokeWidth={1.2} />
      ))}
    </g>
  )
}

// Where a fraction of a path's length falls along it.
function along(ps: Pt[], t: number): Pt {
  const lengths = ps.slice(1).map((p, i) => Math.hypot(p[0] - ps[i][0], p[1] - ps[i][1]))
  let k = t * lengths.reduce((a, b) => a + b, 0)
  for (let i = 0; i < lengths.length; i++) {
    if (k <= lengths[i]) {
      const f = lengths[i] ? k / lengths[i] : 0
      return [ps[i][0] + (ps[i + 1][0] - ps[i][0]) * f, ps[i][1] + (ps[i + 1][1] - ps[i][1]) * f]
    }
    k -= lengths[i]
  }
  return ps[ps.length - 1]
}

const pathLength = (ps: Pt[]) => ps.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - ps[i][0], p[1] - ps[i][1]), 0)

// How a tube lies: glass ones a little higher and wider than the metal
// pipe round the back.
const tubeShape = (t: Tube) => (t.back ? { z: 0.4, width: 13 } : { z: 0.45, width: 17 })

// A tube's shadow on the sand, drawn with the floor's other shadows.
function TubeShadow({ tube }: { tube: Tube }) {
  const { width } = tubeShape(tube)
  return <path d={groundPath(tube.path, 0)} transform="translate(5,4)" fill="none" stroke="#5a2a10" strokeWidth={width + 4} strokeLinejoin="round" />
}

// A short band round a tube at either end of a stretch, where it joins
// what it runs between.
function endBand(a: Pt, b: Pt, from: number, to: number): string {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
  const p = (n: number) => `${(a[0] + u[0] * n).toFixed(1)},${(a[1] + u[1] * n).toFixed(1)}`
  return `M${p(from)} L${p(to)}`
}

// A glass tube (or the metal pipe round the back): outlined, banded with
// collars along it and at its ends, an elbow at each bend, a highlight on
// top; and while runs go through its machine, records flowing along it as
// small glass orbs, still where motion is reduced.
function TubeView({ tube, flowing, still }: { tube: Tube; flowing: number; still: boolean }) {
  const { z, width } = tubeShape(tube)
  const glass = !tube.back
  const d = groundPath(tube.path, z)
  const ps = tube.path.map(([x, y]) => project(x, y, z))
  if (ps.length < 2) return null
  const dur = Math.max(2.4, pathLength(ps) / 45)
  const n = glass ? flowing : 0
  const last = ps.length - 1
  const ends = endBand(ps[0], ps[1], 1, 9) + ' ' + endBand(ps[last], ps[last - 1], 1, 9)
  const bands = endBand(ps[0], ps[1], 2.25, 7.75) + ' ' + endBand(ps[last], ps[last - 1], 2.25, 7.75)
  return (
    <g className="task-factory-tube" aria-hidden pointerEvents="none">
      <path d={d} fill="none" stroke={INK} strokeWidth={width + (glass ? 5 : 4)} strokeLinejoin="round" />
      <path d={d} fill="none" stroke={glass ? '#e2f1f7' : '#8f7a62'} strokeOpacity={glass ? 0.78 : 1} strokeWidth={width} strokeLinejoin="round" />
      {glass && <path d={d} fill="none" stroke="#9fc4d6" strokeOpacity={0.35} strokeWidth={width * 0.35} strokeLinejoin="round" transform={`translate(0,${width * 0.22})`} />}
      {range(n).map((i) =>
        still ? (
          <circle key={i} cx={along(ps, (i + 0.5) / n)[0]} cy={along(ps, (i + 0.5) / n)[1]} r={6.5} fill={url(ID.orbGlass)} stroke={INK} strokeWidth={1.2} />
        ) : (
          <circle key={i} r={6.5} fill={url(ID.orbGlass)} stroke={INK} strokeWidth={1.2} opacity={0}>
            <animateMotion dur={`${dur}s`} begin={`${(-i * dur) / n}s`} repeatCount="indefinite" path={d} />
            <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.08;0.92;1" dur={`${dur}s`} begin={`${(-i * dur) / n}s`} repeatCount="indefinite" />
          </circle>
        ),
      )}
      <path d={d} fill="none" stroke={INK} strokeWidth={width + 9} strokeDasharray="7 46" strokeDashoffset={-20} />
      <path d={d} fill="none" stroke="#a8927a" strokeWidth={width + 6} strokeDasharray="4.5 48.5" strokeDashoffset={-21.25} />
      <path d={ends} fill="none" stroke={INK} strokeWidth={width + 9} />
      <path d={bands} fill="none" stroke="#a8927a" strokeWidth={width + 6} />
      {ps.slice(1, -1).map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={(width + 7) / 2} fill="#a8927a" stroke={INK} strokeWidth={1.6} />
          <circle cx={x - 2} cy={y - 2} r={(width + 7) / 5} fill="#cdb79a" />
        </g>
      ))}
      <path d={d} fill="none" stroke="#fff" strokeOpacity={glass ? 0.8 : 0.35} strokeWidth={3} strokeLinejoin="round" transform={`translate(0,${-width * 0.28})`} />
    </g>
  )
}

// What a column's problem means, said plainly on its pad's label.
const PROBLEM_WORDS: Record<TaskColumnProblem, string> = {
  gone: 'its struct was deleted',
  trash: 'its struct is in the trash',
  hidden: "its struct isn't one you see",
  unshared: 'its struct keeps no records',
}

// How high a pad's slab stands: under its crates, else a little.
function slabHeight(pad: Pad): number {
  return pad.crates.length ? clamp(Math.min(...pad.crates.map((c) => c.z)), 0.15, 0.6) : 0.35
}

// Where a resting column's warehouse stands: on the part of its lot its
// crates leave free at the back, else beside them, else behind the lot.
function warehouseLot(pad: Pad): { x: number; y: number; w: number; d: number; z: number } {
  const m = 0.15
  const h = slabHeight(pad)
  if (pad.crates.length === 0) return { x: pad.x + m, y: pad.y + m, w: pad.w - 2 * m, d: clamp(pad.d * 0.55, 1.4, pad.d - 2 * m), z: h }
  const back = Math.min(...pad.crates.map((c) => c.y)) - pad.y
  const side = Math.min(...pad.crates.map((c) => c.x)) - pad.x
  if (back >= 1.6) return { x: pad.x + m, y: pad.y + m, w: pad.w - 2 * m, d: Math.min(back - 2 * m, 4.5), z: h }
  if (side >= 1.6) return { x: pad.x + m, y: pad.y + m, w: Math.min(side - 2 * m, 4.5), d: pad.d - 2 * m, z: h }
  return { x: pad.x, y: pad.y - 3.2, w: pad.w, d: 3, z: 0 }
}

// A warehouse: its doors on the side facing its crates, glowing slats in
// them, a lit strip down its other side, a cap on its roof with units and
// vents on it.
function Warehouse({ x, y, w, d, z }: { x: number; y: number; w: number; d: number; z: number }) {
  const h = clamp(Math.max(d * 0.95, 1.9), 1.4, 2.6)
  const doors = Math.max(1, Math.floor((w - 0.4) / 1.85))
  const pitch = (w - 0.4) / doors
  const dw = Math.min(1.35, pitch - 0.45)
  const top = z + h
  const line = (a: P3, b: P3, stroke: string, sw: number, filter?: string) => {
    const [x1, y1] = proj(a)
    const [x2, y2] = proj(b)
    return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={sw} strokeLinecap="round" filter={filter} />
  }
  const unitW = Math.min(1.6, w * 0.3)
  const unitD = Math.min(1.3, d * 0.5)
  // A sawtooth roof over its left part, skylights facing its right.
  const roof = top + 0.3
  const teeth = Math.max(1, Math.floor((w * 0.6) / 1.1))
  const tooth = (w * 0.6) / teeth
  const [fx, fy] = project(x + w - 0.35 - unitW / 2, y + 0.35 + unitD / 2, roof + 0.45)
  return (
    <g aria-hidden>
      <Box x={x} y={y} z={z} w={w} d={d} h={h} />
      {range(doors).map((k) => {
        const a = x + 0.2 + k * pitch + (pitch - dw) / 2
        const dh = z + h * 0.74
        return (
          <g key={k}>
            <Face ps={[[a, y + d, z + 0.12], [a + dw, y + d, z + 0.12], [a + dw, y + d, dh], [a, y + d, dh]]} fill="#2f4747" />
            {range(5).map((j) => {
              const sz = z + 0.35 + (j * (dh - z - 0.55)) / 4
              return <g key={j}>{line([a + 0.15, y + d, sz], [a + dw - 0.15, y + d, sz], CYAN, 2.4, url(ID.glow))}</g>
            })}
          </g>
        )
      })}
      {line([x + w, y + 0.4, z + h * 0.82], [x + w, y + d - 0.4, z + h * 0.82], AMBER, 3, url(ID.glow))}
      {range(Math.max(2, Math.floor(d / 0.9))).map((k) => {
        const py = y + 0.35 + k * 0.9
        return py < y + d - 0.3 ? <g key={k}>{line([x + w, py, z + 0.25], [x + w, py, z + h * 0.68], DARK[2], 1.4)}</g> : null
      })}
      <Box x={x - 0.15} y={y - 0.15} z={top} w={w + 0.3} d={d + 0.3} h={0.3} c={DARK} />
      {range(teeth).map((k) => {
        const a = x + 0.25 + k * tooth
        const b = a + tooth
        const y0 = y + 0.25
        const y1 = y + d - 0.25
        const rise = 0.55
        return (
          <g key={k}>
            <Face ps={[[a, y1, roof], [b, y1, roof], [b, y1, roof + rise]]} fill={METAL[1]} sw={1.2} />
            <Face ps={[[a, y0, roof], [b, y0, roof + rise], [b, y1, roof + rise], [a, y1, roof]]} fill={METAL[0]} sw={1.2} />
            <Face ps={[[b, y0, roof], [b, y1, roof], [b, y1, roof + rise], [b, y0, roof + rise]]} fill="#7fd3cf" sw={1.2} />
            <Seg a={[b, y0 + 0.3, roof + rise * 0.75]} b={[b, y1 - 0.5, roof + rise * 0.75]} stroke="#fff" width={1.4} />
          </g>
        )
      })}
      {w >= 3 && (
        <>
          <Box x={x + w - unitW - 0.35} y={y + 0.35} z={roof} w={unitW} d={unitD} h={0.45} />
          <ellipse cx={fx} cy={fy} rx={Math.min(unitW, unitD) * 0.36 * RX} ry={Math.min(unitW, unitD) * 0.36 * RY} fill="#4a3a2c" stroke={INK} strokeWidth={1.2} />
          <path d={`M${fx - 6},${fy - 3} L${fx + 6},${fy + 3} M${fx + 6},${fy - 3} L${fx - 6},${fy + 3}`} stroke={METAL[1]} strokeWidth={1.6} />
        </>
      )}
    </g>
  )
}

// A barrier across a pad whose column shows no records, toward its front,
// and a sign on a post at its front left corner, clear of its label.
const PROBLEM_SIGN: Record<TaskColumnProblem, string> = { gone: '×', trash: '!', hidden: '?', unshared: '!' }

function ClosedSign({ pad, z, problem }: { pad: Pad; z: number; problem: TaskColumnProblem }) {
  const cy = pad.y + pad.d * 0.62
  const x0 = pad.x + Math.min(1.4, pad.w * 0.3)
  const x1 = pad.x + pad.w - Math.min(0.7, pad.w * 0.2)
  const lo = z + 0.45
  const hi = z + 0.75
  const stripes = Math.max(2, Math.round((x1 - x0) / 0.55))
  const step = (x1 - x0) / stripes
  const post: Pt = [pad.x + 0.55, pad.y + pad.d - 0.55]
  const [sx, sy] = project(post[0], post[1], z + 1.45)
  return (
    <g aria-hidden>
      <Box x={x0 - 0.08} y={cy - 0.08} z={z} w={0.16} d={0.16} h={0.8} c={DARK} sw={1.2} />
      <Box x={x1 - 0.08} y={cy - 0.08} z={z} w={0.16} d={0.16} h={0.8} c={DARK} sw={1.2} />
      <Face ps={[[x0, cy, lo], [x1, cy, lo], [x1, cy, hi], [x0, cy, hi]]} fill="#ffd75e" />
      {range(stripes)
        .filter((k) => k % 2 === 1)
        .map((k) => (
          <Face key={k} ps={[[x0 + k * step, cy, lo], [x0 + (k + 0.6) * step, cy, lo], [x0 + (k + 1) * step, cy, hi], [x0 + (k + 0.4) * step, cy, hi]]} fill="#3b2a1e" sw={0} />
        ))}
      <Box x={post[0] - 0.06} y={post[1] - 0.06} z={z} w={0.12} d={0.12} h={1.2} c={DARK} sw={1.2} />
      <rect x={sx - 15} y={sy - 15} width={30} height={30} rx={6} fill="#fbeedd" stroke={INK} strokeWidth={1.8} />
      <text x={sx} y={sy + 7} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={20} fill={INK}>
        {PROBLEM_SIGN[problem]}
      </text>
    </g>
  )
}

// The bays painted on a pad where its pile's bottom crates stand, four a
// side, so a pad holding few records still reads as a loading floor.
const BAYS = 4
const BAY_PITCH = 1.03

function Bays({ pad, z }: { pad: Pad; z: number }) {
  const span = CRATE + (BAYS - 1) * BAY_PITCH
  if (span > Math.min(pad.w, pad.d) - 0.4) return null
  const mx = pad.x + (pad.w - span) / 2
  const my = pad.y + (pad.d - span) / 2
  const cells = range(BAYS * BAYS).map((k) => {
    const x = mx + (k % BAYS) * BAY_PITCH
    const y = my + Math.floor(k / BAYS) * BAY_PITCH
    return points([project(x, y, z), project(x + CRATE, y, z), project(x + CRATE, y + CRATE, z), project(x, y + CRATE, z)])
  })
  return (
    <g aria-hidden fill="#c9b494" fillOpacity={0.35} stroke="#e8d6b8" strokeOpacity={0.35} strokeWidth={1}>
      {cells.map((c, k) => (
        <polygon key={k} points={c} />
      ))}
    </g>
  )
}

// A column's pad: a slab with a dashed rim and bolts at its corners, how
// many more records it holds than its pile shows painted on its front, its
// crates as given, a warehouse when it rests, a barrier when it shows no
// records, and an amber beacon while its column tries records again soon.
function PadView({ pad, onOpen }: { pad: Pad; onOpen: (column: number, record: SharedRecord) => void }) {
  const { x, y, w, d } = pad
  const h = slabHeight(pad)
  const lot = pad.rests ? warehouseLot(pad) : null
  const behind = lot !== null && lot.z === 0
  const inset = 0.2
  const corners: P3[] = [
    [x + inset, y + inset, h],
    [x + w - inset, y + inset, h],
    [x + w - inset, y + d - inset, h],
    [x + inset, y + d - inset, h],
  ]
  const [mx, my] = project(x + 0.35, y + d, h * 0.22)
  return (
    <g className="task-factory-pad">
      {lot && behind && <Warehouse {...lot} />}
      <g opacity={pad.problem ? 0.82 : 1}>
        <Box x={x} y={y} z={0} w={w} d={d} h={h} c={SLAB} />
      </g>
      <polygon points={points(corners.map(proj))} fill="none" stroke="#e8d6b8" strokeOpacity={0.6} strokeWidth={1.4} strokeDasharray="6 6" />
      {corners.map((c, i) => {
        const [bx, by] = proj(c)
        return <ellipse key={i} cx={bx} cy={by} rx={2.6} ry={1.6} fill="#6d5b47" />
      })}
      {!pad.rests && !pad.problem && <Bays pad={pad} z={h} />}
      {pad.more > 0 && (
        <text
          transform={`matrix(0.894,0.447,0,1,${mx.toFixed(1)},${my.toFixed(1)})`}
          fontFamily={FONT}
          fontWeight={700}
          fontSize={clamp(h * TILE_X * 0.72, 7, 11)}
          fill="#f3e6d0"
          aria-hidden
        >
          +{pad.more} more
        </text>
      )}
      {lot && !behind && <Warehouse {...lot} />}
      {pad.crates.map((c) => (
        <CrateItem key={c.record.id} crate={c} onOpen={onOpen} />
      ))}
      {pad.problem && <ClosedSign pad={pad} z={h} problem={pad.problem} />}
      {pad.retrying > 0 && <Beacon x={x + w - 0.25} y={y + d - 0.25} z={h} color="amber" />}
    </g>
  )
}

type OnOpen = (column: number, record: SharedRecord) => void

// A run going, glowing as an orb: amber at work, orange waiting for a
// person (the app's colours for each), opening its record.
function OrbView({ orb, at, r, onOpen }: { orb: Orb; at: P3; r: number; onOpen: OnOpen }) {
  const [cx, cy] = proj(at)
  return (
    <Hit className="task-factory-orb" label={`${named(orb.key, orb.title)} · ${orbStatus(orb)}`} onActivate={() => onOpen(orb.column, orb.record)}>
      <Halo cx={cx} cy={cy} r={r * 3} color={orb.waiting ? 'waiting' : 'running'} className={orb.waiting ? 'task-factory-breathe' : 'task-factory-pulse'} />
      <circle cx={cx} cy={cy} r={r} fill={url(orb.waiting ? ID.orbWaiting : ID.orbRunning)} stroke={INK} strokeWidth={1.4} />
      <circle cx={cx} cy={cy} r={r * 0.45} fill="#fffbe8" opacity={0.55} />
      <circle cx={cx - r * 0.35} cy={cy - r * 0.4} r={r * 0.24} fill="#fff" opacity={0.85} />
    </Hit>
  )
}

// A machine's look, given what it is drawn with: its runs' orbs at the
// spots its chamber holds them, and whether steam stands still.
type Look = { m: Machine; still: boolean; orbs: (spots: P3[], r: number) => ReactNode }

// Points of a line on the floor, for lights and seams.
function Seg({ a, b, stroke, width, filter }: { a: P3; b: P3; stroke: string; width: number; filter?: string }) {
  const [x1, y1] = proj(a)
  const [x2, y2] = proj(b)
  return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={width} strokeLinecap="round" filter={filter} />
}

// Hazard stripes along a box's lower edge, from one world point to
// another on the floor, between two heights.
function Stripes({ from, to, z0, z1 }: { from: Pt; to: Pt; z0: number; z1: number }) {
  const n = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.3))
  const at = (t: number, z: number): P3 => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, z]
  return (
    <g aria-hidden>
      <Face ps={[at(0, z0), at(1, z0), at(1, z1), at(0, z1)]} fill={BEACON_AMBER} sw={1} />
      {range(n)
        .filter((k) => k % 2 === 0)
        .map((k) => (
          <polygon key={k} points={points([at(k / n, z0), at((k + 0.5) / n, z0), at(Math.min(1, (k + 1) / n), z1), at((k + 0.5) / n, z1)].map(proj))} fill={INK} opacity={0.85} />
        ))}
    </g>
  )
}

// Look 0: a smokestack factory, furnace windows glowing down its lit side,
// a screen on its other, three banded chimneys steaming on its roof and a
// glass chamber at its front corner holding its runs.
function SmokeStack({ m, still, orbs }: Look) {
  const { x, y, w, d } = m
  const s = Math.min(w, d) / 3
  const base = 0.45 * s
  const bx = x + 0.35 * s
  const by = y + 0.35 * s
  const bw = w - 0.7 * s
  const bd = d - 0.7 * s
  const bh = 1.7 * s
  const roof = base + bh
  const n = m.orbs.length
  // The chamber holds its orbs two a row, side by side as seen.
  const rows = Math.ceil(n / 2)
  const chamber = { x: x + w - 0.42 * s, y: y + d - 0.42 * s, z: base, r: 0.5 * s, h: Math.max(1.35 * s, 0.62 * s + rows * 0.44 * s) }
  const spots: P3[] = range(n).map((i) => {
    const side = n - i === 1 && i % 2 === 0 ? 0 : i % 2 === 0 ? -0.17 * s : 0.17 * s
    return [chamber.x + side, chamber.y - side, base + 0.38 * s + Math.floor(i / 2) * 0.44 * s]
  })
  const windows = Math.max(2, Math.floor((bw - 0.9 * s) / (0.62 * s)))
  const stacks = (
    [
      [x + w / 3, y + d / 3],
      [x + (2 * w) / 3, y + d * 0.37],
      [x + w * 0.4, y + d * 0.67],
    ] as Pt[]
  ).sort((p, q) => p[0] + p[1] - (q[0] + q[1]))
  return (
    <g>
      <Box x={x} y={y} z={0} w={w} d={d} h={base} c={DARK} />
      <Stripes from={[x, y + d]} to={[x + w, y + d]} z0={base * 0.25} z1={base * 0.7} />
      <Stripes from={[x + w, y]} to={[x + w, y + d]} z0={base * 0.25} z1={base * 0.7} />
      <Box x={bx} y={by} z={base} w={bw} d={bd} h={bh} />
      <Seg a={[bx, by + bd, base + bh * 0.62]} b={[bx + bw, by + bd, base + bh * 0.62]} stroke={METAL[2]} width={1.4} />
      {range(windows).map((k) => {
        const a = bx + 0.25 * s + k * 0.62 * s
        return <Face key={k} ps={[[a, by + bd, base + 0.3 * s], [a + 0.32 * s, by + bd, base + 0.3 * s], [a + 0.32 * s, by + bd, base + 1.0 * s], [a, by + bd, base + 1.0 * s]]} fill={AMBER} filter={url(ID.glow)} />
      })}
      <Face ps={[[bx + bw, by + 0.35 * s, base + 0.5 * s], [bx + bw, by + bd - 0.75 * s, base + 0.5 * s], [bx + bw, by + bd - 0.75 * s, base + 1.3 * s], [bx + bw, by + 0.35 * s, base + 1.3 * s]]} fill={CYAN} filter={url(ID.glow)} />
      <Seg a={[bx + bw, by + 0.5 * s, base + 0.8 * s]} b={[bx + bw, by + bd - 0.9 * s, base + 0.95 * s]} stroke="#1f6f68" width={1.6} />
      <Pipe path={[[bx + bw, by + 0.18 * s, base + 1.45 * s], [bx + bw + 0.22 * s, by + 0.18 * s, base + 1.45 * s], [bx + bw + 0.22 * s, by + 0.18 * s, base]]} width={5 * s + 2} />
      <Box x={x + 0.55 * s} y={y + 0.55 * s} z={roof} w={w - 1.1 * s} d={d - 1.1 * s} h={0.3 * s} c={DARK} />
      {stacks.map(([cx, cy], i) => (
        <Chimney key={i} x={cx} y={cy} z={roof + 0.3 * s} r={0.3 * s} h={1.05 * s} />
      ))}
      <GlassBack {...chamber} />
      {orbs(spots, Math.min(9, 7.5 * s))}
      <GlassFront {...chamber} />
      <Cyl x={chamber.x} y={chamber.y} z={chamber.z + chamber.h} r={chamber.r * 1.1} h={0.14 * s} c={DARK} sw={1.3} />
      {stacks.map(([cx, cy], i) => (
        <Steam key={i} x={cx} y={cy} z={roof + 1.35 * s} n={5} still={still} />
      ))}
    </g>
  )
}

// Look 1: a tall reactor, a glass core between four posts with hot tubes
// glowing in it and its runs rising through it, a cyan ring on its floor,
// a lit slab on top with a roof house and two chimneys.
function Reactor({ m, still, orbs }: Look) {
  const { x, y, w, d } = m
  const s = Math.min(w, d) / 4
  const cx = x + w / 2
  const cy = y + d / 2
  const base = 0.5 * s
  const post = (px: number, py: number) => <Box x={px} y={py} z={base} w={0.3 * s} d={0.3 * s} h={3.6 * s} />
  const tubes: Pt[] = [
    [-0.75, -0.4],
    [0.6, -0.65],
    [-0.6, 0.65],
    [0.72, 0.6],
  ]
  const hot = (front: boolean) =>
    tubes
      .filter(([dx, dy]) => dx + dy > 0 === front)
      .map(([dx, dy], i) => <Cyl key={i} x={cx + dx * s} y={cy + dy * s} z={base} r={0.11 * s} h={3.0 * s} c={HOT} sw={1} filter={url(ID.glow)} />)
  const n = m.orbs.length
  const spots: P3[] = range(n).map((i) => {
    const a = -0.6 + i * 2.4
    const rad = n > 1 ? 0.5 * s : 0
    const z = n > 1 ? base + 0.85 * s + (i * 1.9 * s) / (n - 1) : base + 1.8 * s
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, z]
  })
  const [rx, ry] = project(cx, cy, base + 0.05 * s)
  const lights = range(4).map((k) => project(x + 0.6 * s + k * ((w - 1.2 * s) / 3), y + d - 0.05 * s, 4.35 * s))
  return (
    <g>
      <Box x={x} y={y} z={0} w={w} d={d} h={base} c={DARK} />
      <Stripes from={[x, y + d]} to={[x + w, y + d]} z0={base * 0.25} z1={base * 0.7} />
      <Stripes from={[x + w, y]} to={[x + w, y + d]} z0={base * 0.25} z1={base * 0.7} />
      {post(x + 0.2 * s, y + 0.2 * s)}
      {post(x + w - 0.5 * s, y + 0.2 * s)}
      {post(x + 0.2 * s, y + d - 0.5 * s)}
      <ellipse cx={rx} cy={ry} rx={1.45 * s * RX} ry={1.45 * s * RY} fill="none" stroke={CYAN} strokeWidth={4} filter={url(ID.glow)} />
      <Cyl x={cx} y={cy} z={base} r={1.38 * s} h={0.16 * s} c={DARK} sw={1.3} />
      <GlassBack x={cx} y={cy} z={base + 0.16 * s} r={1.3 * s} h={2.9 * s} />
      {hot(false)}
      {orbs(spots, Math.min(12, 11 * s))}
      {hot(true)}
      <GlassFront x={cx} y={cy} z={base + 0.16 * s} r={1.3 * s} h={2.9 * s} />
      <Cyl x={cx} y={cy} z={base + 3.06 * s} r={0.95 * s} h={0.54 * s} c={DARK} />
      {post(x + w - 0.5 * s, y + d - 0.5 * s)}
      <Seg a={[x + w - 0.35 * s, y + d - 0.2 * s, base + 0.4 * s]} b={[x + w - 0.35 * s, y + d - 0.2 * s, base + 3.2 * s]} stroke={CYAN} width={2.4} filter={url(ID.glow)} />
      <Box x={x + 0.05 * s} y={y + 0.05 * s} z={4.1 * s} w={w - 0.1 * s} d={d - 0.1 * s} h={0.5 * s} />
      {lights.map(([lx, ly], k) => (
        <circle key={k} cx={lx} cy={ly} r={2.8} fill={k % 2 ? AMBER : CYAN} stroke={INK} strokeWidth={0.8} filter={url(ID.glow)} />
      ))}
      <Box x={x + 0.9 * s} y={y + 0.9 * s} z={4.6 * s} w={w - 1.8 * s} d={d - 1.8 * s} h={0.9 * s} c={DARK} />
      {range(2).map((k) => {
        const a = x + 1.2 * s + k * 0.9 * s
        return <Face key={k} ps={[[a, y + d - 0.9 * s, 4.8 * s], [a + 0.5 * s, y + d - 0.9 * s, 4.8 * s], [a + 0.5 * s, y + d - 0.9 * s, 5.3 * s], [a, y + d - 0.9 * s, 5.3 * s]]} fill={AMBER} filter={url(ID.glow)} />
      })}
      <Chimney x={x + 1.4 * s} y={y + 1.4 * s} z={5.5 * s} r={0.34 * s} h={1.1 * s} />
      <Chimney x={x + w - 1.4 * s} y={y + 1.5 * s} z={5.5 * s} r={0.34 * s} h={1.1 * s} />
      <Steam x={x + 1.4 * s} y={y + 1.4 * s} z={6.6 * s} n={3} still={still} />
      <Steam x={x + w - 1.4 * s} y={y + 1.5 * s} z={6.6 * s} n={3} still={still} />
    </g>
  )
}

// Look 2: a dome on four legs braced to its body, a glowing cyan ring and
// lights round the body, a hot plate under a glass dome holding its runs.
function Dome({ m, orbs }: Look) {
  const { x, y, w, d } = m
  const s = Math.min(w, d) / 4
  const cx = x + w / 2
  const cy = y + d / 2
  const leg = (px: number, py: number) => {
    const lx = px + 0.22 * s
    const ly = py + 0.22 * s
    const l = Math.hypot(lx - cx, ly - cy) || 1
    const to: P3 = [cx + ((lx - cx) / l) * 1.45 * s, cy + ((ly - cy) / l) * 1.45 * s, 1.55 * s]
    return (
      <g>
        <Box x={px - 0.1 * s} y={py - 0.1 * s} z={0} w={0.65 * s} d={0.65 * s} h={0.15 * s} c={DARK} sw={1.3} />
        <Box x={px} y={py} z={0.15 * s} w={0.45 * s} d={0.45 * s} h={1.75 * s} c={DARK} />
        <Box x={px - 0.12 * s} y={py - 0.12 * s} z={1.9 * s} w={0.7 * s} d={0.7 * s} h={0.35 * s} />
        <Pipe path={[[lx, ly, 2.1 * s], to]} width={6 * s + 2} color={METAL[2]} />
      </g>
    )
  }
  const n = m.orbs.length
  const plate = 2.4 * s
  const spots: P3[] = range(n).map((i) => {
    const a = 0.4 + (i * 2 * Math.PI) / Math.max(1, n)
    const rad = n > 1 ? 0.42 * s : 0
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, plate + 0.42 * s]
  })
  const [px, py] = project(cx, cy, plate)
  const drx = 1.0 * s * RX
  const dry = 1.0 * s * RY
  const dh = 1.0 * s * 40
  const dome = `M${px - drx},${py} A${drx},${dh} 0 0 1 ${px + drx},${py} A${drx},${dry} 0 0 1 ${px - drx},${py} Z`
  const [gx, gy] = project(cx, cy, 1.55 * s)
  const grx = 1.62 * s * RX
  const gry = 1.62 * s * RY
  const lights = range(8)
    .map((k) => (k * Math.PI) / 4)
    .filter((a) => Math.cos(a) + Math.sin(a) > 0.2)
    .map((a) => project(cx + Math.cos(a) * 1.6 * s, cy + Math.sin(a) * 1.6 * s, 1.2 * s))
  return (
    <g>
      {leg(x, y)}
      {leg(x + w - 0.45 * s, y)}
      {leg(x, y + d - 0.45 * s)}
      <Cyl x={cx} y={cy} z={0.9 * s} r={1.6 * s} h={1.25 * s} c={DARK} />
      <path d={`M${gx - grx},${gy} A${grx},${gry} 0 0 0 ${gx + grx},${gy}`} fill="none" stroke={CYAN} strokeWidth={3.5} filter={url(ID.glow)} />
      {lights.map(([lx, ly], k) => (
        <circle key={k} cx={lx} cy={ly} r={3} fill={CYAN} filter={url(ID.glow)} />
      ))}
      <Face ps={[[cx + 0.25 * s, cy + 1.6 * s, 0.95 * s], [cx + 0.85 * s, cy + 1.35 * s, 0.95 * s], [cx + 0.85 * s, cy + 1.35 * s, 1.35 * s], [cx + 0.25 * s, cy + 1.6 * s, 1.35 * s]]} fill="#4a3a2c" sw={1.2} />
      <Cyl x={cx} y={cy} z={2.15 * s} r={1.3 * s} h={0.25 * s} />
      <ellipse cx={px} cy={py} rx={1.08 * s * RX} ry={1.08 * s * RY} fill={url(ID.halo('amber'))} />
      <ellipse cx={px} cy={py} rx={1.0 * s * RX} ry={1.0 * s * RY} fill="#f6a03c" stroke={INK} strokeWidth={1.6} />
      <ellipse cx={px} cy={py} rx={0.65 * s * RX} ry={0.65 * s * RY} fill="none" stroke="#ffe1a0" strokeWidth={2} />
      <path d={dome} fill="rgba(40, 90, 110, 0.16)" />
      {orbs(spots, Math.min(11, 10 * s))}
      <path d={dome} fill="rgba(205, 235, 250, 0.36)" stroke={INK} strokeWidth={1.6} />
      <path d={`M${px - drx * 0.66},${py - dh * 0.3} A${drx * 0.72},${dh * 0.78} 0 0 1 ${px - drx * 0.08},${py - dh * 0.9}`} fill="none" stroke="#fff" strokeOpacity={0.8} strokeWidth={3.2} strokeLinecap="round" />
      <path d={`M${px + drx * 0.5},${py - dh * 0.62} A${drx * 0.6},${dh * 0.7} 0 0 1 ${px + drx * 0.74},${py - dh * 0.3}`} fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.8} strokeLinecap="round" />
      <path d={`M${px - drx},${py} A${drx},${dry} 0 0 0 ${px + drx},${py}`} fill="none" stroke={METAL[2]} strokeWidth={3} />
      <Cyl x={cx} y={cy} z={plate + 1.0 * s * 1.22} r={0.12 * s} h={0.22 * s} c={DARK} sw={1.2} />
      {leg(x + w - 0.45 * s, y + d - 0.45 * s)}
    </g>
  )
}

// A machine for a column several flows take the state of: dim and idle,
// its shutter down, a sign with a question mark in front of it.
function ConflictMachine({ m }: { m: Machine }) {
  const { x, y, w, d } = m
  const s = Math.min(w, d) / 3
  const base = 0.4 * s
  const bx = x + 0.3 * s
  const by = y + 0.3 * s
  const bw = w - 0.6 * s
  const bd = d - 0.6 * s
  const bh = 1.4 * s
  const [sx, sy] = project(x + w - 0.3 * s, y + d - 0.3 * s, base + 1.75 * s)
  return (
    <g>
      <g filter={url(ID.dim)}>
        <Box x={x} y={y} z={0} w={w} d={d} h={base} c={DARK} />
        <Box x={bx} y={by} z={base} w={bw} d={bd} h={bh} />
        <Face ps={[[bx + 0.3 * s, by + bd, base + 0.05 * s], [bx + bw - 0.4 * s, by + bd, base + 0.05 * s], [bx + bw - 0.4 * s, by + bd, base + bh * 0.8], [bx + 0.3 * s, by + bd, base + bh * 0.8]]} fill="#5c4b39" />
        {range(5).map((k) => (
          <Seg key={k} a={[bx + 0.35 * s, by + bd, base + 0.2 * s + k * bh * 0.14]} b={[bx + bw - 0.45 * s, by + bd, base + 0.2 * s + k * bh * 0.14]} stroke="#3e3226" width={1.2} />
        ))}
        <Box x={bx + 0.4 * s} y={by + 0.4 * s} z={base + bh} w={bw * 0.45} d={bd * 0.45} h={0.3 * s} c={DARK} />
        <Cyl x={bx + bw * 0.72} y={by + bd * 0.35} z={base + bh} r={0.25 * s} h={0.5 * s} c={DARK} />
      </g>
      <Cyl x={x + w - 0.3 * s} y={y + d - 0.3 * s} z={base} r={0.07 * s} h={1.5 * s} c={DARK} sw={1.2} />
      <rect x={sx - 16} y={sy - 16} width={32} height={32} rx={6} transform={`rotate(45 ${sx} ${sy})`} fill="#ffd75e" stroke={INK} strokeWidth={1.8} />
      <text x={sx} y={sy + 7} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={20} fill={INK}>
        ?
      </text>
    </g>
  )
}

// A flow's machine in its look, its runs' orbs in its chamber.
function MachineView({ machine, still, onOpen }: { machine: Machine; still: boolean; onOpen: OnOpen }) {
  if (machine.conflict) return <ConflictMachine m={machine} />
  const orbs = (spots: P3[], r: number) =>
    machine.orbs.map((o, i) => <OrbView key={`${o.column}:${o.record.id}`} orb={o} at={spots[i]} r={r} onOpen={onOpen} />)
  const look = { m: machine, still, orbs }
  const [gx, gy] = project(machine.x + machine.w / 2, machine.y + machine.d / 2, 0)
  const lit = machine.orbs.length > 0
  return (
    <g className="task-factory-machine">
      {lit && (
        <ellipse
          cx={gx}
          cy={gy}
          rx={(machine.w / 2 + 1.2) * RX}
          ry={(machine.d / 2 + 1.2) * RY}
          fill={url(ID.halo(machine.orbs.some((o) => !o.waiting) ? 'running' : 'waiting'))}
          opacity={0.4}
          aria-hidden
        />
      )}
      {machine.variant === 0 ? <SmokeStack {...look} /> : machine.variant === 1 ? <Reactor {...look} /> : <Dome {...look} />}
    </g>
  )
}

// A robot by a machine for a run at work: treads, a body, a head with a
// glowing eye, an arm reaching out, and on its antenna a light in the
// app's colour for running; it bobs as it works.
function Robot({ at, title }: { at: Pt; title: string }) {
  const [x, y] = at
  const [sx, sy] = project(x, y, 0)
  const [hx, hy] = project(x, y, 1.25)
  const [ax, ay] = project(x + 0.3, y + 0.3, 0.65)
  // Robots side by side keep their own time.
  const delay = `${(-(Math.abs(x * 7.3 + y * 3.1) % 1.2)).toFixed(2)}s`
  return (
    <g className="task-factory-robot">
      <title>{title}</title>
      <ellipse cx={sx + 8} cy={sy + 4} rx={30} ry={11} fill="#5a2a10" opacity={0.22} filter={url(ID.soft)} />
      <Box x={x - 0.45} y={y - 0.4} z={0} w={0.9} d={0.26} h={0.3} c={DARK} sw={1.3} />
      <Box x={x - 0.45} y={y + 0.14} z={0} w={0.9} d={0.26} h={0.3} c={DARK} sw={1.3} />
      {range(3).map((k) => {
        const [wx, wy] = project(x - 0.3 + k * 0.3, y + 0.4, 0.15)
        return <circle key={k} cx={wx} cy={wy} r={2.2} fill="#4a3a2c" />
      })}
      <g className="task-factory-bob" style={{ animationDelay: delay }}>
        <Box x={x - 0.34} y={y - 0.3} z={0.3} w={0.68} d={0.6} h={0.48} sw={1.3} />
        <Cyl x={x} y={y} z={0.78} r={0.13} h={0.25} c={DARK} sw={1.2} />
        <line x1={hx - 3} y1={hy - 9} x2={hx - 6} y2={hy - 22} stroke={INK} strokeWidth={1.6} />
        <circle className="task-factory-blink" cx={hx - 6} cy={hy - 23} r={3.4} style={{ fill: 'var(--status-running)' }} stroke={INK} strokeWidth={1} />
        <circle cx={hx} cy={hy} r={10} fill={METAL[0]} stroke={INK} strokeWidth={1.4} />
        <circle cx={hx + 3} cy={hy + 1} r={4.5} fill={CYAN} stroke={INK} strokeWidth={1} filter={url(ID.glow)} />
        <g className="task-factory-arm" style={{ transformOrigin: `${ax}px ${ay}px`, animationDelay: delay }}>
          <path d={`M${ax},${ay} l14,-10 l10,8`} fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
          <path d={`M${ax},${ay} l14,-10 l10,8`} fill="none" stroke={METAL[1]} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
    </g>
  )
}

// A person by a machine with a tablet, for a run waiting for someone: an
// orange "!" over them in the app's colour for waiting.
function Person({ at, alert, title }: { at: Pt; alert: boolean; title: string }) {
  const [sx, sy] = project(at[0], at[1], 0)
  return (
    <g className="task-factory-person">
      <title>{title}</title>
      <ellipse cx={sx + 6} cy={sy + 2} rx={18} ry={7} fill="#5a2a10" opacity={0.25} filter={url(ID.soft)} />
      <rect x={sx - 8} y={sy - 22} width={6} height={22} rx={2} fill="#6d6a66" stroke={INK} strokeWidth={1.3} />
      <rect x={sx + 1} y={sy - 22} width={6} height={22} rx={2} fill="#5d5a57" stroke={INK} strokeWidth={1.3} />
      <rect x={sx - 15} y={sy - 44} width={8} height={18} rx={3} fill="#7d7973" stroke={INK} strokeWidth={1.3} />
      <rect x={sx - 10} y={sy - 46} width={20} height={26} rx={7} fill="#b3aea5" stroke={INK} strokeWidth={1.4} />
      <rect x={sx - 9} y={sy - 38} width={18} height={3} fill={alert ? '#ff9a4d' : '#e9d8bd'} opacity={0.9} />
      <circle cx={sx} cy={sy - 54} r={10} fill="#cfcac1" stroke={INK} strokeWidth={1.4} />
      <ellipse cx={sx + 3} cy={sy - 54} rx={6.5} ry={5} fill="#2c3e45" stroke={INK} strokeWidth={1} />
      <circle cx={sx + 1} cy={sy - 56} r={1.6} fill="#fff" opacity={0.8} />
      <rect x={sx + 3} y={sy - 40} width={14} height={10} rx={2} fill={alert ? '#ff9a4d' : CYAN} stroke={INK} strokeWidth={1.2} filter={url(ID.glow)} />
      {alert && (
        <g className="task-factory-alert">
          <circle cx={sx + 20} cy={sy - 80} r={12} style={{ fill: 'var(--status-waiting)' }} stroke={INK} strokeWidth={1.6} />
          <text x={sx + 20} y={sy - 74} textAnchor="middle" fontFamily={FONT} fontWeight={800} fontSize={17} fill="#fff">
            !
          </text>
        </g>
      )}
    </g>
  )
}

// A part of a label's second line, after a dot in its status's colour.
type Part = { text: string; dot?: string }

// How wide a text is drawn, measured on a canvas in the labels' font, else
// guessed.
let measurer: CanvasRenderingContext2D | null | undefined
function textWidth(text: string, size: number, weight: number): number {
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!measurer) return text.length * size * 0.56
  measurer.font = `${weight} ${size}px ${FONT}`
  return measurer.measureText(text).width
}

const TITLE_SIZE = 16
const SUB_SIZE = 12.5
const SEP = ' · '
const DOT = '● '

// What a pad's label says: how many records its column holds, stuck,
// trying again and resting; or why it shows none.
function padParts(p: Pad): Part[] {
  if (p.problem) return [{ text: PROBLEM_WORDS[p.problem] }]
  const parts: Part[] = [{ text: `${p.total} ${p.total === 1 ? 'record' : 'records'}` }]
  if (p.stuck.length > 0) parts.push({ text: `${p.stuck.length} stuck`, dot: FAILED })
  if (p.retrying > 0) parts.push({ text: `${p.retrying} trying again`, dot: BEACON_AMBER })
  if (p.rests) parts.push({ text: 'resting', dot: '#a9dcbf' })
  return parts
}

// What a machine's label says: how many of the runs going in it are at
// work and how many wait for a person; or that several flows take its
// column's state.
function machineParts(m: Machine): Part[] {
  if (m.conflict) return [{ text: 'Several flows take this state; pick one in Flows', dot: '#ffd75e' }]
  if (m.running + m.waiting === 0) return [{ text: 'nothing going' }]
  const parts: Part[] = []
  if (m.running > 0) parts.push({ text: `${m.running} at work`, dot: 'var(--status-running)' })
  if (m.waiting > 0) parts.push({ text: `${m.waiting} waiting for a person`, dot: 'var(--status-waiting)' })
  return parts
}

const machineName = (m: Machine) => m.name || 'A flow you don’t see'

// A label over a pad or machine: a dark pill, its caret pointing down at
// the point given, its name and what it holds, opening its popover by a
// click, Enter or Space, with a ring round it while it has the focus;
// zoomed about its point so it reads the same however small the floor
// draws.
function Label({
  at,
  title,
  parts,
  zoom,
  expanded,
  onToggle,
  onEscape,
}: {
  at: [number, number, number]
  title: string
  parts: Part[]
  zoom: number
  expanded: boolean
  onToggle: (anchor: SVGGElement) => void
  onEscape: () => void
}) {
  const [sx, sy] = proj(at)
  const subWidth = parts.reduce(
    (n, p, i) => n + textWidth(p.text, SUB_SIZE, 600) + (p.dot ? textWidth(DOT, 10, 600) : 0) + (i > 0 ? textWidth(SEP, SUB_SIZE, 600) : 0),
    0,
  )
  const w = Math.ceil(Math.max(textWidth(title, TITLE_SIZE, 700), subWidth) + 32)
  const h = parts.length > 0 ? 46 : 32
  const top = sy - 8 - h
  const left = sx - w / 2
  const keys = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onToggle(e.currentTarget)
    } else if (e.key === 'Escape' && expanded) {
      e.stopPropagation()
      onEscape()
    }
  }
  return (
    <g
      role="button"
      tabIndex={0}
      className="task-factory-label"
      aria-label={`${title}: ${parts.map((p) => p.text).join(', ')}`}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      transform={zoom === 1 ? undefined : `translate(${sx.toFixed(1)} ${sy.toFixed(1)}) scale(${zoom.toFixed(3)}) translate(${(-sx).toFixed(1)} ${(-sy).toFixed(1)})`}
      onClick={(e) => onToggle(e.currentTarget)}
      onKeyDown={keys}
    >
      <rect className="task-factory-ring" x={left - 4} y={top - 4} width={w + 8} height={h + 8} rx={15} />
      <rect className="task-factory-pill" x={left} y={top} width={w} height={h} rx={12} />
      <polygon points={`${sx - 8},${sy - 9} ${sx},${sy} ${sx + 8},${sy - 9}`} fill="#2a1c13" />
      <path d={`M${sx - 8},${sy - 8} L${sx},${sy} L${sx + 8},${sy - 8}`} fill="none" stroke="#7a573b" strokeWidth={1.6} />
      <text x={sx} y={top + (parts.length > 0 ? 20 : 21)} textAnchor="middle" fontSize={TITLE_SIZE} fontWeight={700} fill="#fbeedd">
        {title}
      </text>
      {parts.length > 0 && (
        <text x={sx} y={top + 37} textAnchor="middle" fontSize={SUB_SIZE} fontWeight={600} fill="#efe0c8">
          {parts.map((p, i) => (
            <tspan key={i}>
              {i > 0 && <tspan fill="#a08a70">{SEP}</tspan>}
              {p.dot && (
                <tspan fontSize={10} style={{ fill: p.dot }}>
                  {DOT}
                </tspan>
              )}
              {p.text}
            </tspan>
          ))}
        </text>
      )}
    </g>
  )
}

// When a run started, by the clock: the time alone today, else the date.
function startedAt(iso: string): string {
  const t = new Date(iso)
  return t.toDateString() === new Date().toDateString()
    ? t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : t.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

// A popover over the floor, under the label it opened from (over it when
// the window leaves more room there), its caret pointing at it, in the
// page's top layer so nothing clips it; it closes on Escape, its × or a
// press outside it but on its label, which toggles it.
const POP_WIDTH = 340

function Popover({ anchor, label, onClose, children }: { anchor: Element; label: string; onClose: (refocus: boolean) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  // Placed again as each render finds its label, the board refreshing
  // perhaps moving it, and as anything scrolls or the window resizes.
  const placed = useRef(() => {})
  useLayoutEffect(() => {
    placed.current()
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const popover = typeof el.showPopover === 'function' ? el : null
    const place = () => {
      const at = anchor.getBoundingClientRect()
      const mid = at.left + at.width / 2
      const left = clamp(mid - POP_WIDTH / 2, 8, window.innerWidth - POP_WIDTH - 8)
      const below = window.innerHeight - at.bottom - 18
      const above = at.top - 18
      const down = below >= Math.min(300, el.scrollHeight || 300) || below >= above
      el.style.left = `${left}px`
      el.style.setProperty('--caret', `${clamp(mid - left, 18, POP_WIDTH - 18)}px`)
      el.style.top = down ? `${at.bottom + 10}px` : 'auto'
      el.style.bottom = down ? 'auto' : `${window.innerHeight - at.top + 10}px`
      el.style.maxHeight = `${Math.max(180, down ? below : above)}px`
      el.dataset.side = down ? 'below' : 'above'
    }
    placed.current = place
    place()
    if (popover && !popover.matches(':popover-open')) popover.showPopover()
    place()
    el.focus({ preventScroll: true })
    document.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    const away = (e: MouseEvent) => {
      const target = e.target as Node
      if (!el.contains(target) && !anchor.contains(target)) close.current(false)
    }
    document.addEventListener('mousedown', away)
    return () => {
      document.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      document.removeEventListener('mousedown', away)
      if (popover?.isConnected && popover.matches(':popover-open')) popover.hidePopover()
    }
  }, [anchor])
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose(true)
    }
  }
  return (
    <div ref={ref} className="task-factory-pop" role="dialog" aria-label={label} tabIndex={-1} popover="manual" style={{ width: POP_WIDTH }} onKeyDown={keys}>
      {children}
    </div>
  )
}

// A record in a popover's list: a dot in its status's colour, its key and
// title, how it stands, opening it.
type Row = { column: number; record: SharedRecord; key: string; title: string; status: string; words: string }

function RecordRow({ row, onOpen, children }: { row: Row; onOpen: OnOpen; children?: ReactNode }) {
  return (
    <li className="task-factory-pop-row">
      <button className="task-factory-pop-record" onClick={() => onOpen(row.column, row.record)} title={`Open ${row.key}`}>
        <span className={`task-factory-pop-dot ${row.status}`} aria-hidden />
        <span className="task-factory-pop-key">{row.key}</span>
        {row.title && <span className="task-factory-pop-title">{row.title}</span>}
        <span className={`task-factory-pop-status ${row.status}`}>{row.words}</span>
      </button>
      {children}
    </li>
  )
}

// Why a column shows no records, in full, as its column on the board says.
function ProblemText({ problem }: { problem: TaskColumnProblem }) {
  switch (problem) {
    case 'gone':
      return <>Its struct was deleted for good. Change the column to pick another, or take it off the board.</>
    case 'trash':
      return (
        <>
          Its struct is in the trash; <a href={pageHash('#/trash')}>restore it</a> to see its records again.
        </>
      )
    case 'hidden':
      return <>Its struct isn&rsquo;t one you see; its owner can give it to a team of yours, or everyone.</>
    case 'unshared':
      return <>Its struct keeps no records now; share its object again to see them.</>
  }
}

function PopHead({ title, sub, onClose }: { title: string; sub: string; onClose: () => void }) {
  return (
    <>
      <header className="task-factory-pop-head">
        <h2>{title}</h2>
        <button className="panel-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {sub && <p className="task-factory-pop-sub">{sub}</p>}
    </>
  )
}

// A pad's popover: its column's records on the floor, stuck first, then
// those with runs going, those tried again soon and the rest, each opening
// its record, a stuck one with Try again when the board lets whoever looks
// start it again.
function PadPopover({ pad, going, onOpen, onRetry, onClose }: { pad: Pad; going: Orb[]; onOpen: OnOpen; onRetry?: (records: number[]) => void; onClose: () => void }) {
  const crate = (c: Crate): Row => ({ column: c.column, record: c.record, key: c.key, title: c.title, status: c.kind, words: crateStatus(c) })
  const rows: Row[] = [
    ...pad.stuck.map(crate),
    ...going.map((o) => ({ column: o.column, record: o.record, key: o.key, title: o.title, status: o.waiting ? 'waiting' : 'running', words: orbStatus(o) })),
    ...pad.crates.filter((c) => c.kind === 'retrying').map(crate),
    ...pad.crates.filter((c) => c.kind !== 'retrying').map(crate),
  ]
  const stuck = pad.stuck.map((c) => c.record.id)
  return (
    <>
      <PopHead title={pad.name} sub={pad.problem ? '' : padParts(pad).map((p) => p.text).join(' · ')} onClose={onClose} />
      {pad.problem ? (
        <p className="task-factory-pop-note">
          <ProblemText problem={pad.problem} />
        </p>
      ) : rows.length === 0 ? (
        <p className="task-factory-pop-note">No records here now.</p>
      ) : (
        <ul className="task-factory-pop-list">
          {rows.map((r) => (
            <RecordRow key={`${r.status}:${r.record.id}`} row={r} onOpen={onOpen}>
              {r.status === 'stuck' && onRetry && (
                <button className="task-factory-pop-retry" onClick={() => onRetry([r.record.id])} title="Start its column's flow on it again, from the board's next turn">
                  Try again
                </button>
              )}
            </RecordRow>
          ))}
        </ul>
      )}
      {pad.more > 0 && <p className="task-factory-pop-note">and {pad.more} more on the board&rsquo;s cards</p>}
      {stuck.length > 1 && onRetry && (
        <button className="task-factory-pop-retry all" onClick={() => onRetry(stuck)}>
          Try all {stuck.length} stuck again
        </button>
      )}
    </>
  )
}

// A machine's popover: the runs going in it, each opening its record, with
// the steps going in it, when it started and a link to the run; or, for a
// column several flows take, which they are.
function MachinePopover({ machine, onOpen, onClose }: { machine: Machine; onOpen: OnOpen; onClose: () => void }) {
  const sub = machineParts(machine)
    .map((p) => p.text)
    .join(' · ')
  if (machine.conflict) {
    return (
      <>
        <PopHead title={machineName(machine)} sub={sub} onClose={onClose} />
        <p className="task-factory-pop-note">
          {listOf(machine.conflict)} {machine.conflict.length === 2 ? 'both take' : 'all take'} this column&rsquo;s state, so while the board plays it starts none of them. Pick
          the one it starts in Flows.
        </p>
      </>
    )
  }
  return (
    <>
      <PopHead title={machineName(machine)} sub={sub} onClose={onClose} />
      {machine.orbs.length === 0 ? (
        <p className="task-factory-pop-note">Nothing goes in it now.</p>
      ) : (
        <ul className="task-factory-pop-list">
          {machine.orbs.map((o) => {
            const steps = o.run.steps ?? []
            const row: Row = { column: o.column, record: o.record, key: o.key, title: o.title, status: o.waiting ? 'waiting' : 'running', words: orbStatus(o) }
            return (
              <RecordRow key={`${o.column}:${o.record.id}`} row={row} onOpen={onOpen}>
                <p className="task-factory-pop-run">
                  {steps.length > 0 && <span>at {listOf(steps)}</span>}
                  {o.run.started && <span>started {startedAt(o.run.started)}</span>}
                  <a href={pageHash(`#/flows/${o.run.flow}/runs/${o.run.run}`)} title="Open the run on its flow's board">
                    run #{o.run.run}
                  </a>
                </p>
              </RecordRow>
            )
          })}
        </ul>
      )}
      {machine.more > 0 && <p className="task-factory-pop-note">and {machine.more} more going</p>}
      {machine.flow && machine.flow.name && (
        <a className="task-factory-pop-flow" href={pageHash(`#/flows/${machine.flow.id}`)}>
          Open {machine.flow.name}
        </a>
      )}
    </>
  )
}

// The filters and gradients the drawing uses: glows, soft shadows, the
// sand's grain, the dimming of an idle machine, the vignette, steam and
// orbs, and a soft halo per colour.
function Defs() {
  const stop = (offset: string, color: string, opacity = 1) => <stop offset={offset} style={{ stopColor: color, stopOpacity: opacity }} />
  return (
    <defs>
      <filter id={ID.glow} x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation={5} result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id={ID.soft} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={5} />
      </filter>
      <filter id={ID.grain} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency={0.85} numOctaves={2} seed={3} />
        <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.18  0 0 0 0 0.08  0 0 0 0.45 0" />
      </filter>
      <filter id={ID.dim}>
        <feColorMatrix type="saturate" values="0.2" />
        <feComponentTransfer>
          <feFuncR type="linear" slope={0.8} />
          <feFuncG type="linear" slope={0.8} />
          <feFuncB type="linear" slope={0.82} />
        </feComponentTransfer>
      </filter>
      <radialGradient id={ID.vignette} cx="50%" cy="46%" r="72%">
        {stop('58%', '#5a2a10', 0)}
        {stop('100%', '#4a200a', 0.55)}
      </radialGradient>
      <radialGradient id={ID.puff}>
        {stop('0%', '#fffaf2', 0.95)}
        {stop('55%', '#f7f2ea', 0.7)}
        {stop('100%', '#f7f2ea', 0)}
      </radialGradient>
      <radialGradient id={ID.orbGlass} cx="35%" cy="30%" r="70%">
        {stop('0%', '#ffffff')}
        {stop('45%', '#cfe3ee')}
        {stop('100%', '#7e9fb4')}
      </radialGradient>
      <radialGradient id={ID.orbRunning} cx="35%" cy="30%" r="70%">
        {stop('0%', '#fff8dc')}
        {stop('45%', 'color-mix(in srgb, var(--status-running) 55%, #ffd27a)')}
        {stop('100%', 'color-mix(in srgb, var(--status-running) 82%, #3b2a1e)')}
      </radialGradient>
      <radialGradient id={ID.orbWaiting} cx="35%" cy="30%" r="70%">
        {stop('0%', '#fff0e0')}
        {stop('45%', 'color-mix(in srgb, var(--status-waiting) 55%, #ffa060)')}
        {stop('100%', 'color-mix(in srgb, var(--status-waiting) 82%, #3b2a1e)')}
      </radialGradient>
      {Object.entries(HALOS).map(([name, color]) => (
        <radialGradient key={name} id={ID.halo(name)}>
          {stop('0%', color, 0.85)}
          {stop('40%', color, 0.45)}
          {stop('100%', color, 0)}
        </radialGradient>
      ))}
    </defs>
  )
}

// A box's shadow on the sand, cast down to the right.
function shadowOf(x: number, y: number, w: number, d: number, k = 0.9): string {
  return points([project(x + k, y - 0.2), project(x + w + k, y - 0.2), project(x + w + k, y + d + k * 0.4), project(x + k * 0.3, y + d + k * 0.4)])
}

// How the drawing fits the room it has: as large as the room lets the
// whole floor show, within a scale where labels stay readable and a small
// floor isn't blown up, scrolling past that; the sand fills the rest.
const MIN_SCALE = 0.6
const MAX_SCALE = 1.3

type Room = { width: number; height: number }

function fit(b: Scene['bounds'], room: Room | null) {
  const bw = Math.max(1, b.width)
  const bh = Math.max(1, b.height)
  if (!room || room.width <= 0 || room.height <= 0) return { x: b.x, y: b.y, width: bw, height: bh, w: bw, h: bh, scale: 1 }
  const s = clamp(Math.min(room.width / bw, room.height / bh), MIN_SCALE, MAX_SCALE)
  const w = Math.floor(Math.max(room.width, bw * s))
  const h = Math.floor(Math.max(room.height, bh * s))
  return { x: b.x - (w / s - bw) / 2, y: b.y - (h / s - bh) / 2, width: w / s, height: h / s, w, h, scale: s }
}

// Which label's popover is open, and the label it opened from.
type Opened = { key: string; anchor: SVGGElement }

const padKey = (p: Pad) => `pad:${p.column}`
const machineKey = (m: Machine) => `machine:${m.id}`

// The Factory view of a task board, drawing the floor given (factoryScene
// in factory.ts): onOpen opens a record, as its card does, and onRetry,
// when whoever looks may, starts stuck records' column's flow on them again.
export function TaskFactory({ scene, onOpen, onRetry }: { scene: Scene; onOpen: OnOpen; onRetry?: (records: number[]) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Room | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () =>
      setRoom((r) => (r && r.width === el.clientWidth && r.height === el.clientHeight ? r : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const still = useReducedMotion()
  const [opened, setOpened] = useState<Opened | null>(null)
  const view = fit(scene.bounds, room)
  // Labels drawn larger as the floor draws smaller, so they stay readable.
  const zoom = clamp(1 / view.scale, 0.85, 1.55)
  const machines = useMemo(() => new Map(scene.machines.map((m) => [m.id, m])), [scene.machines])
  const seed = useMemo(() => {
    for (const d of scene.drawables) if (d.kind === 'decor') return d.decor.seed
    return 7
  }, [scene.drawables])
  // The stuck crate drawn last along each pad's front, which the row's
  // beacon stands beside.
  const lastStuck = useMemo(() => {
    const last = new Map<number, Crate>()
    for (const d of scene.drawables) {
      if (d.kind !== 'stuck') continue
      const was = last.get(d.crate.column)
      if (!was || d.crate.x - d.crate.y >= was.x - was.y) last.set(d.crate.column, d.crate)
    }
    return last
  }, [scene.drawables])

  // Records flowing through a tube while runs go in the machine it serves.
  const flowing = (t: Tube) => {
    const m = machines.get(t.to) ?? machines.get(t.from)
    return m && !m.conflict ? Math.min(3, m.orbs.length + m.more) : 0
  }
  const toggle = (key: string) => (anchor: SVGGElement) => setOpened((o) => (o?.key === key ? null : { key, anchor }))
  const close = (refocus: boolean) => {
    const anchor = opened?.anchor
    setOpened(null)
    if (refocus) anchor?.focus()
  }
  // A record opened from a popover closes it, the record's dialog taking
  // the focus.
  const openFromPopover: OnOpen = (column, record) => {
    close(false)
    onOpen(column, record)
  }
  const openPad = opened ? scene.pads.find((p) => padKey(p) === opened.key) : undefined
  const openMachine = opened ? scene.machines.find((m) => machineKey(m) === opened.key) : undefined
  const nameOf = (id: string) => {
    const m = machines.get(id)
    return m ? machineName(m) : 'its flow'
  }

  const drawn = (d: Drawable, i: number) => {
    switch (d.kind) {
      case 'pad':
        return <PadView key={padKey(d.pad)} pad={d.pad} onOpen={onOpen} />
      case 'machine':
        return <MachineView key={machineKey(d.machine)} machine={d.machine} still={still} onOpen={onOpen} />
      case 'stuck':
        return (
          <StuckCrate
            key={`stuck:${d.crate.column}:${d.crate.record.id}`}
            crate={d.crate}
            beacon={lastStuck.get(d.crate.column) === d.crate}
            onOpen={onOpen}
          />
        )
      case 'robot':
        return <Robot key={`robot:${i}`} at={d.at} title={`A run at work in ${nameOf(d.machine)}`} />
      case 'person':
        return <Person key={`person:${i}`} at={d.at} alert={d.alert} title={`A run in ${nameOf(d.machine)} waiting for a person`} />
      case 'decor':
        return <DecorView key={`decor:${i}`} decor={d.decor} />
    }
  }

  return (
    <div ref={box} className={still ? 'task-factory still' : 'task-factory'}>
      <svg
        className="task-factory-floor"
        width={view.w}
        height={view.h}
        viewBox={`${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.width.toFixed(1)} ${view.height.toFixed(1)}`}
        role="group"
        aria-label="The board as a factory floor"
        preserveAspectRatio="xMidYMid slice"
        fontFamily={FONT}
      >
        <Defs />
        <Ground x={view.x} y={view.y} width={view.width} height={view.height} seed={seed} />
        <g aria-hidden pointerEvents="none" filter={url(ID.soft)} opacity={0.2} fill="#5a2a10">
          {scene.pads.map((p) => (
            <polygon key={padKey(p)} points={shadowOf(p.x, p.y, p.w, p.d, 0.7)} />
          ))}
          {scene.machines.map((m) => (
            <polygon key={machineKey(m)} points={shadowOf(m.x, m.y, m.w, m.d, m.conflict ? 0.8 : 1.4)} />
          ))}
          {scene.tubes.map((t, i) => (
            <TubeShadow key={i} tube={t} />
          ))}
        </g>
        <g>
          {scene.tubes.map((t, i) => (
            <TubeView key={`${t.from}>${t.to}:${i}`} tube={t} flowing={flowing(t)} still={still} />
          ))}
        </g>
        {scene.drawables.map(drawn)}
        <rect x={view.x} y={view.y} width={view.width} height={view.height} fill={url(ID.vignette)} pointerEvents="none" aria-hidden />
        <g>
          {scene.pads.map((p) => (
            <Label
              key={padKey(p)}
              at={p.label}
              title={p.name}
              parts={padParts(p)}
              expanded={opened?.key === padKey(p)}
              onToggle={toggle(padKey(p))}
              zoom={zoom}
              onEscape={() => close(true)}
            />
          ))}
          {scene.machines.map((m) => (
            <Label
              key={machineKey(m)}
              at={m.label}
              title={machineName(m)}
              parts={machineParts(m)}
              expanded={opened?.key === machineKey(m)}
              onToggle={toggle(machineKey(m))}
              zoom={zoom}
              onEscape={() => close(true)}
            />
          ))}
        </g>
      </svg>
      {opened && openPad && (
        <Popover key={opened.key} anchor={opened.anchor} label={openPad.name} onClose={close}>
          <PadPopover
            pad={openPad}
            going={scene.machines.flatMap((m) => m.orbs.filter((o) => o.column === openPad.column))}
            onOpen={openFromPopover}
            onRetry={onRetry}
            onClose={() => close(true)}
          />
        </Popover>
      )}
      {opened && openMachine && (
        <Popover key={opened.key} anchor={opened.anchor} label={machineName(openMachine)} onClose={close}>
          <MachinePopover machine={openMachine} onOpen={openFromPopover} onClose={() => close(true)} />
        </Popover>
      )}
    </div>
  )
}
