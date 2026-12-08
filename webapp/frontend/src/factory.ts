import type { BoardFlow, CardRun, SharedRecord, TaskColumn, TaskColumnProblem } from './api'
import type { StripItem } from './boardflows'

// A task board drawn as a factory floor, its Factory view (TaskFactory.tsx):
// each column a pad its records stack up on as crates, each flow moving a
// column's records on a machine, glass tubes from a pad to the machine
// taking its records and on to the pads holding the states it leaves them
// in, and a metal pipe round the back for a flow that sends records back to
// an earlier column. A run going on a record takes its crate off the pad
// into its flow's machine, where it glows as an orb, beside a robot for a
// run at work or a person for one waiting for someone; a record the board
// skips as stuck lies by its pad in red, one its column tries again soon
// is amber; a column that rests is a warehouse. What moves which column's
// records on is the Flows strip's model (boardflows.ts). Pure, so
// scripts/factory.ts checks it; the drawing is TaskFactory.tsx's.

// The floor is laid out in world units on the ground (x running down to the
// right of the screen, y down to the left) and z up, one unit a tile; a
// point is drawn at project(x, y, z), in px of the drawing at scale 1.
export const TILE_X = 32
export const TILE_Y = 16
export const TILE_Z = 32

export type Pt = [number, number]

export function project(x: number, y: number, z = 0): Pt {
  return [(x - y) * TILE_X, (x + y) * TILE_Y - z * TILE_Z]
}

const fmt = (p: Pt) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`

// An SVG polygon's points.
export function points(ps: Pt[]): string {
  return ps.map(fmt).join(' ')
}

// The three faces a box on the floor shows, as polygons' points: its top,
// its side facing down to the left (+y, lit) and the one facing down to the
// right (+x, in shade). Drawn left, right, top.
export function boxFaces(x: number, y: number, z: number, w: number, d: number, h: number): { top: string; left: string; right: string } {
  const t = z + h
  return {
    top: points([project(x, y, t), project(x + w, y, t), project(x + w, y + d, t), project(x, y + d, t)]),
    left: points([project(x, y + d, z), project(x + w, y + d, z), project(x + w, y + d, t), project(x, y + d, t)]),
    right: points([project(x + w, y, z), project(x + w, y + d, z), project(x + w, y + d, t), project(x + w, y, t)]),
  }
}

// A standing cylinder centred at x, y: its outline as a path, the shaded
// right part of its side, and the ellipse of its top.
export function cylinder(x: number, y: number, z: number, r: number, h: number) {
  const [bx, by] = project(x, y, z)
  const [tx, ty] = project(x, y, z + h)
  const rx = r * TILE_X * Math.SQRT2
  const ry = r * TILE_Y * Math.SQRT2
  const f = (n: number) => n.toFixed(1)
  const body = `M${f(bx - rx)},${f(ty)} L${f(bx - rx)},${f(by)} A${f(rx)},${f(ry)} 0 0 0 ${f(bx + rx)},${f(by)} L${f(bx + rx)},${f(ty)} Z`
  const shade =
    `M${f(bx + rx * 0.3)},${f(ty + ry * 0.95)} L${f(bx + rx * 0.3)},${f(by + ry * 0.95)} ` +
    `A${f(rx)},${f(ry)} 0 0 0 ${f(bx + rx)},${f(by)} L${f(bx + rx)},${f(ty)} A${f(rx)},${f(ry)} 0 0 1 ${f(bx + rx * 0.3)},${f(ty + ry * 0.95)} Z`
  return { body, shade, top: { cx: tx, cy: ty, rx, ry } }
}

// An SVG path through world points on the floor at height z.
export function groundPath(path: Pt[], z = 0): string {
  return path.map(([x, y], i) => (i === 0 ? 'M' : 'L') + fmt(project(x, y, z))).join(' ')
}

// How a record shows: in its column's pile, amber as its column tries it
// again soon, red by the pad as the board skips it as stuck, mint in a
// column that rests.
export type CrateKind = 'queued' | 'retrying' | 'stuck' | 'resting'

// A record as a crate: which column and record, its key and title as its
// card shows them, the run its card shows, if any, and where it stands, the
// corner of a cube of side CRATE nearest the world's origin.
export type Crate = {
  column: number
  record: SharedRecord
  key: string
  title: string
  kind: CrateKind
  run?: CardRun
  x: number
  y: number
  z: number
}

// A crate's side; one stands on each slot of a pile.
export const CRATE = 0.95

// A column as a pad, its corner at x, y, w by d: its crates in the order
// they are drawn (back to front, layer by layer), how many more it holds
// than its pile shows, its stuck records lying by it, how many it tries
// again soon, how many it holds in all (cards.matched), the one state it
// holds ('' for none or several), whether it rests (a warehouse), why it
// shows no records, and where its label goes.
export type Pad = {
  column: number
  name: string
  x: number
  y: number
  w: number
  d: number
  crates: Crate[]
  more: number
  stuck: Crate[]
  retrying: number
  total: number
  state: string
  rests: boolean
  problem?: TaskColumnProblem
  label: [number, number, number]
}

// A run going in a machine: the record it goes on, its column, and whether
// it is at work or waiting for a person.
export type Orb = { column: number; record: SharedRecord; key: string; title: string; run: CardRun; waiting: boolean }

// A flow as a machine, its corner at x, y, w by d, drawn as one of a few
// looks (variant) so neighbours differ: the runs going in it, how many more
// than it shows, how many of them all are at work and how many wait for a
// person, where its robots (one per run at work, a few at most) and
// people (one per run waiting, a few at most) stand, and where its label
// goes. A column several flows take the state of gets a machine of its own
// naming them (conflict), which starts nothing.
export type Machine = {
  id: string
  flow: BoardFlow | null
  name: string
  variant: 0 | 1 | 2
  x: number
  y: number
  w: number
  d: number
  orbs: Orb[]
  more: number
  running: number
  waiting: number
  robots: Pt[]
  people: { at: Pt; alert: boolean }[]
  conflict?: string[]
  label: [number, number, number]
}

// A tube on the floor through world points, from a pad to a machine or a
// machine to a pad; back is a pipe round the back to an earlier column.
export type Tube = { from: string; to: string; path: Pt[]; back: boolean }

// Scenery on free ground, drawn from its seed.
export type Decor = { kind: 'crystals' | 'plant' | 'rocks'; x: number; y: number; scale: number; seed: number }

// What is drawn on the floor in order, back to front.
export type Drawable =
  | { kind: 'pad'; pad: Pad }
  | { kind: 'machine'; machine: Machine }
  | { kind: 'stuck'; crate: Crate }
  | { kind: 'robot'; at: Pt; machine: string }
  | { kind: 'person'; at: Pt; alert: boolean; machine: string }
  | { kind: 'decor'; decor: Decor }

// The floor: its pads and machines, its tubes (drawn first, on the ground),
// everything else back to front, and the box in drawing px around it all,
// labels included, which the drawing's viewBox takes.
export type Scene = {
  pads: Pad[]
  machines: Machine[]
  tubes: Tube[]
  drawables: Drawable[]
  bounds: { x: number; y: number; width: number; height: number }
}

// The key and title a record's card shows, which the page works out.
export type Describe = (column: number, record: SharedRecord) => { key: string; title: string }

// The floor for a board's columns, given what the Flows strip reads of
// each (strip in boardflows.ts) and how to name a record; seed picks the
// scenery, so a board's floor stays as it was from one look to the next.
export function factoryScene(columns: TaskColumn[], items: (StripItem | null)[], describe: Describe, seed: number): Scene {
  const pads = placePads(columns, items)
  const { machines, homes, feeds } = placeMachines(items, pads)
  const going = fill(columns, describe, pads, machines)
  const tubes = routeTubes(items, pads, machines, homes, feeds)
  const spots = standing(pads, machines, tubes)
  machines.forEach((m) => {
    const at = spots.get(m.id) ?? []
    const runs = going.get(m.id) ?? { running: 0, waiting: 0 }
    m.running = runs.running
    m.waiting = runs.waiting
    // A robot for each run going, a person for each waiting, as many as
    // show; where too few places are clear, the more numerous give way.
    let robots = Math.min(ROBOTS_SHOWN, runs.running)
    let people = Math.min(PEOPLE_SHOWN, runs.waiting)
    while (robots + people > at.length) {
      if (robots >= people) robots--
      else people--
    }
    const peopleFrom = at.length >= ROBOTS_SHOWN + PEOPLE_SHOWN ? ROBOTS_SHOWN : robots
    m.robots = at.slice(0, robots)
    m.people = at.slice(peopleFrom, peopleFrom + people).map((p) => ({ at: p, alert: true }))
  })
  const decor = scatter(seed, pads, machines, tubes, [...spots.values()].flat())
  return {
    pads,
    machines,
    tubes,
    drawables: backToFront(pads, machines, decor),
    bounds: boundsOf(pads, machines, tubes, decor),
  }
}

// The floor's sizes, in world units. A pad is PAD a side, its pile's
// bottom layer four crates PITCH apart; a column that rests is a lot
// LOT_W by LOT_D, its crates in a block at the front, leaving the back for
// a shed. Each pad stands GAP_X right of the one before and STEP_Y further
// back, so the columns read left to right on screen, gently descending; a
// machine, MACHINE a side, stands MACHINE_GAP behind the pad it takes from,
// up and to the right of it on screen. STRIP is the ground in front of a
// pad its stuck records lie on, which tubes keep off.
const PAD = 5
const LOT_W = 7
const LOT_D = 6
const MACHINE = 4
const GAP_X = 4
const STEP_Y = 4
const MACHINE_GAP = 5
const PITCH = 1.03
const STRIP = 1.5
const FIRST: Pt = [4, 20]

// How thick a pad is: its crates stand on it, its stuck records beside it
// on the ground.
export const PAD_H = 0.35

// How many of each a pad or machine shows at most: stuck records by a pad,
// runs in a machine, robots and people beside it.
const STUCK_SHOWN = 4
const ORBS_SHOWN = 4
const ROBOTS_SHOWN = 3
const PEOPLE_SHOWN = 2

// How high a machine's label stands, over the tallest look it may have, and
// how far a pad's stands over its pile.
const MACHINE_TOP = 7.4
const OVER_PILE = 0.7
// A lot's label stands at least this high, over a shed at its back.
const LOT_TOP = 3.6

type Rect = { x: number; y: number; w: number; d: number }

const nameOf = (f: BoardFlow) => f.name || 'A flow you don’t see'

// One pad per column, in the board's order.
function placePads(columns: TaskColumn[], items: (StripItem | null)[]): Pad[] {
  let x = FIRST[0]
  return columns.map((c, i) => {
    const rests = c.maxRuns === 0
    const w = rests ? LOT_W : PAD
    const d = rests ? LOT_D : PAD
    const y = FIRST[1] - STEP_Y * i
    const pad: Pad = {
      column: i,
      name: c.name,
      x,
      y,
      w,
      d,
      crates: [],
      more: 0,
      stuck: [],
      retrying: 0,
      total: c.problem || !c.cards ? 0 : c.cards.matched,
      state: items[i]?.state ?? '',
      rests,
      label: [x + w / 2, y + d / 2, rests ? LOT_TOP : PAD_H + OVER_PILE],
    }
    if (c.problem) pad.problem = c.problem
    x += w + GAP_X
    return pad
  })
}

// A machine for each flow moving some column's records on, behind the first
// of them, and one naming the flows of each column several take the state
// of, behind it; which column each machine stands behind (homes) and which
// machine each column's records go to (feeds), by the column's place.
function placeMachines(items: (StripItem | null)[], pads: Pad[]) {
  const machines: Machine[] = []
  const homes = new Map<string, number>()
  const feeds = new Map<number, Machine>()
  items.forEach((it, i) => {
    if (!it || i >= pads.length) return
    const out = it.out
    if (out.kind !== 'flow' && out.kind !== 'conflict') return
    const id = out.kind === 'flow' ? `flow:${out.flow.id}` : `conflict:${i}`
    const known = machines.find((m) => m.id === id)
    if (known) {
      feeds.set(i, known)
      return
    }
    const p = pads[i]
    const x = p.x + (p.w - MACHINE) / 2
    const y = p.y - MACHINE_GAP - MACHINE
    const m: Machine = {
      id,
      flow: out.kind === 'flow' ? out.flow : null,
      name: out.kind === 'flow' ? nameOf(out.flow) : 'Pick a flow',
      variant: (machines.length % 3) as 0 | 1 | 2,
      x,
      y,
      w: MACHINE,
      d: MACHINE,
      orbs: [],
      more: 0,
      running: 0,
      waiting: 0,
      robots: [],
      people: [],
      label: [x + MACHINE / 2, y + MACHINE / 2, MACHINE_TOP],
    }
    if (out.kind === 'conflict') m.conflict = out.flows.map(nameOf)
    machines.push(m)
    homes.set(id, i)
    feeds.set(i, m)
  })
  return { machines, homes, feeds }
}


// Where a pad's crates stand, in the order they fill, so a pile stacks up
// as soon as it holds a few, as records gathering in one place should. A
// full pile is a pyramid of layers four, three, two and one crates a side,
// each crate standing on the four below it; it grows as one through the
// pyramids one, two and three crates a side in the pile's front corner (a
// crate, then five, then fourteen), each adding the rows behind the one
// before, layer by layer from the bottom, so every crate goes on crates
// already there. Within a layer the slots fill from the middle out, the
// front first where two are as far from it. A lot's pile is a block four
// wide, three deep and two high.
function slotsOf(pad: Pad): [number, number, number][] {
  const span = (n: number) => CRATE + (n - 1) * PITCH
  const slots: [number, number, number][] = []
  const at = (x: number, y: number, i: number, j: number, z: number): [number, number, number] => [x + i * PITCH, y + j * PITCH, z]
  // The cells of a layer n by m from its middle out, front first.
  const cellsOf = (n: number, m: number) => {
    const cells: [number, number][] = []
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) cells.push([i, j])
    const out = ([i, j]: [number, number]) => (i - (n - 1) / 2) ** 2 + (j - (m - 1) / 2) ** 2
    return cells.sort((a, b) => out(a) - out(b) || b[0] + b[1] - (a[0] + a[1]) || b[0] - a[0])
  }
  if (pad.rests) {
    const x = pad.x + (pad.w - span(4)) / 2
    const y = pad.y + pad.d - 0.45 - span(3)
    for (let l = 0; l < 2; l++) for (const [i, j] of cellsOf(4, 3)) slots.push(at(x, y, i, j, PAD_H + l * CRATE))
    return slots
  }
  const margin = (pad.w - span(4)) / 2
  // Layer l of the full pyramid is 4 - l a side, starting half a crate in
  // per layer; of the one s a side in its front corner, the cells from
  // 4 - s on.
  // Each pyramid's new cells of a layer fill front first, the ones beside
  // the front before the one behind it, so two crates stand side by side
  // rather than one straight behind the other, which reads as a tower.
  const inside = (s: number, l: number, i: number, j: number) => i >= 4 - s && j >= 4 - s && i < 4 - l && j < 4 - l
  for (let s = 1; s <= 4; s++) {
    for (let l = 0; l < s; l++) {
      const off = margin + (l * PITCH) / 2
      const ring = cellsOf(4 - l, 4 - l).filter(([i, j]) => inside(s, l, i, j) && !inside(s - 1, l, i, j))
      ring.sort((a, b) => b[0] + b[1] - (a[0] + a[1]) || Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]))
      for (const [i, j] of ring) slots.push(at(pad.x + off, pad.y + off, i, j, PAD_H + l * CRATE))
    }
  }
  return slots
}

// Puts each column's records where they show: a record with a run going
// in a machine on the floor glows in it as an orb, one the board skips as
// stuck lies in front of its pad, the rest stack up on it, those its column
// tries again soon last, so they sit on top. What a pile has no room for,
// and what the column matched past the records the board read, the pad
// counts as more. Gives back how many runs go in each machine, at work
// and waiting, shown or not, which its robots and people stand for.
function fill(columns: TaskColumn[], describe: Describe, pads: Pad[], machines: Machine[]) {
  const byFlow = new Map<number, Machine>()
  for (const m of machines) if (m.flow) byFlow.set(m.flow.id, m)
  const going = new Map<string, { running: number; waiting: number }>()
  columns.forEach((c, i) => {
    const pad = pads[i]
    if (c.problem || !c.cards) return
    const cards = c.cards
    const queued: Crate[] = []
    const retrying: Crate[] = []
    for (const record of cards.records) {
      const run = cards.runs[record.id]
      const { key, title } = describe(i, record)
      const m = run && (run.status === 'running' || run.status === 'waiting') ? byFlow.get(run.flow) : undefined
      if (run && m) {
        const waits = run.status === 'waiting'
        const count = going.get(m.id) ?? { running: 0, waiting: 0 }
        if (waits) count.waiting++
        else count.running++
        going.set(m.id, count)
        if (m.orbs.length < ORBS_SHOWN) m.orbs.push({ column: i, record, key, title, run, waiting: waits })
        else m.more++
        continue
      }
      const kind: CrateKind =
        run?.status === 'stuck' ? 'stuck' : run?.status === 'retrying' ? 'retrying' : pad.rests ? 'resting' : 'queued'
      const crate: Crate = { column: i, record, key, title, kind, x: 0, y: 0, z: 0 }
      if (run) crate.run = run
      if (kind === 'stuck') pad.stuck.push(crate)
      else if (kind === 'retrying') retrying.push(crate)
      else queued.push(crate)
    }
    const slots = slotsOf(pad)
    const top = retrying.slice(0, slots.length)
    const below = queued.slice(0, slots.length - top.length)
    pad.crates = [...below, ...top]
    // The pile takes the first slots, whose highest go to those tried again
    // soon, so they show on top however small the pile.
    const used = slots.slice(0, pad.crates.length).sort((a, b) => a[2] - b[2])
    pad.crates.forEach((crate, k) => ([crate.x, crate.y, crate.z] = used[k]))
    // Drawn bottom layer first, back to front within each.
    pad.crates.sort((a, b) => a.z - b.z || a.x + a.y - (b.x + b.y) || a.x - b.x)
    pad.retrying = retrying.length
    pad.more = queued.length - below.length + retrying.length - top.length + Math.max(0, cards.matched - cards.records.length)
    // The stuck records lie in a row along the pad's front; those past the
    // first few are listed where the last shown lies, and not drawn.
    pad.stuck.forEach((crate, k) => {
      const at = Math.min(k, STUCK_SHOWN - 1)
      crate.x = pad.x + 0.3 + at * 1.15
      crate.y = pad.y + pad.d + 0.3
      crate.z = 0
    })
    const layers = pad.crates.length === 0 ? 0 : Math.round((pad.crates[pad.crates.length - 1].z - PAD_H) / CRATE) + 1
    pad.label[2] = Math.max(PAD_H + layers * CRATE + OVER_PILE, pad.rests ? LOT_TOP : 0)
  })
  return going
}

// Directions on the floor, by number: along +x, +y, -x and -y. A
// footprint's side is named by the direction leaving it through that side.
const DX = [1, 0, -1, 0]
const DY = [0, 1, 0, -1]
const reverse = (dir: number) => (dir + 2) % 4

// Tubes run on a grid G apart, at least CLEAR from every pad and machine
// but where they leave or enter one, square to its side; two never run
// along each other on neighbouring lines, so at least twice G apart, and
// cross only square on, going straight through. A turn costs BEND, a
// crossing CROSS, besides the length, and a step hugging a pad or machine,
// CLEAR from it, HUG more, so tubes keep to open ground when they can.
const G = 0.5
const CLEAR = 1
const BEND = 1.5
const CROSS = 4
const HUG = 0.3
// A pipe round the back keeps to the back: each step it runs across the
// floor costs this much more for every unit it runs in front of the line
// behind the machines.
const FORWARD = 0.04

// A place on a footprint's side a tube may leave or enter it by: the point
// on the side, which side, the point CLEAR out from it where the tube may
// turn at the earliest, and what taking it costs this tube.
type Port = { x: number; y: number; side: number; ax: number; ay: number; cost: number }

// The sides of a footprint a tube may use, each with what it costs.
type Sides = Partial<Record<0 | 1 | 2 | 3, number>>

// The ports of a footprint's sides: every grid point at least CLEAR from
// the side's corners and from the ports tubes took already, each costing
// its side's cost and a little for how far it is from the side's middle,
// so tubes leave and enter near the middle when nothing else counts.
function portsOf(r: Rect, sides: Sides, taken: Port[]): Port[] {
  const ports: Port[] = []
  for (const [k, cost] of Object.entries(sides)) {
    const side = Number(k)
    const length = side % 2 === 0 ? r.d : r.w
    for (let t = CLEAR; t <= length - CLEAR + 1e-9; t += G) {
      const x = side === 0 ? r.x + r.w : side === 2 ? r.x : r.x + t
      const y = side === 1 ? r.y + r.d : side === 3 ? r.y : r.y + t
      if (taken.some((p) => p.side === side && Math.abs(p.x - x) + Math.abs(p.y - y) < CLEAR - 1e-9)) continue
      ports.push({ x, y, side, ax: x + DX[side] * CLEAR, ay: y + DY[side] * CLEAR, cost: (cost ?? 0) + 0.1 * Math.abs(t - length / 2) })
    }
  }
  return ports
}

// The ground tubes are routed over, G a step: which points lie within
// CLEAR of a pad or machine, which just CLEAR from one, which lie in a
// column's throat, the ground
// between a machine and the pad it stands behind (the column's place and
// one, 0 for none), and which ways the tubes routed so far run through each
// point (1 along x, 2 along y, both where one turns).
type Grid = {
  x0: number
  y0: number
  nx: number
  ny: number
  blocked: Uint8Array
  hugs: Uint8Array
  throats: Int32Array
  runs: Uint8Array
  work: Work
}

// What searches over a grid keep of each state (a point, the way a tube
// goes through it, and whether it passed behind yet): its cost so far and
// the state before it, valid in the round it was seen in, and the round it
// was settled in, so one search needs no clearing after another.
type Work = { round: number; cost: Float64Array; parent: Int32Array; seen: Uint32Array; settled: Uint32Array }

function gridOver(avoid: Rect[], backs: number, throats: Map<number, Rect>): Grid {
  const x0 = Math.floor(Math.min(...avoid.map((r) => r.x))) - 8
  const x1 = Math.ceil(Math.max(...avoid.map((r) => r.x + r.w))) + 8
  const y0 = Math.floor(Math.min(...avoid.map((r) => r.y))) - 6 - 2 * backs
  const y1 = Math.ceil(Math.max(...avoid.map((r) => r.y + r.d))) + 6
  const nx = Math.round((x1 - x0) / G) + 1
  const ny = Math.round((y1 - y0) / G) + 1
  const blocked = new Uint8Array(nx * ny)
  const hugs = new Uint8Array(nx * ny)
  // The points strictly within by of a footprint, given the grid's.
  const within = (r: Rect, by: number, into: Uint8Array) => {
    const i0 = Math.max(0, Math.floor((r.x - by - x0) / G + 1e-9) + 1)
    const i1 = Math.min(nx - 1, Math.ceil((r.x + r.w + by - x0) / G - 1e-9) - 1)
    const j0 = Math.max(0, Math.floor((r.y - by - y0) / G + 1e-9) + 1)
    const j1 = Math.min(ny - 1, Math.ceil((r.y + r.d + by - y0) / G - 1e-9) - 1)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) into[j * nx + i] = 1
  }
  for (const r of avoid) {
    within(r, CLEAR, blocked)
    within(r, CLEAR + G, hugs)
  }
  const inThroat = new Int32Array(nx * ny)
  for (const [column, r] of throats) {
    for (let j = 0; j < ny; j++) {
      const y = y0 + j * G
      if (y <= r.y || y >= r.y + r.d) continue
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * G
        if (x > r.x && x < r.x + r.w) inThroat[j * nx + i] = column + 1
      }
    }
  }
  const states = nx * ny * 8
  const work = { round: 0, cost: new Float64Array(states), parent: new Int32Array(states), seen: new Uint32Array(states), settled: new Uint32Array(states) }
  return { x0, y0, nx, ny, blocked, hugs, throats: inThroat, runs: new Uint8Array(nx * ny), work }
}

// A point's index on the grid, or -1 off it.
function at(g: Grid, x: number, y: number): number {
  const i = Math.round((x - g.x0) / G)
  const j = Math.round((y - g.y0) / G)
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i
}

// Notes the ways a routed tube runs through each point it passes, so the
// next keeps off it.
function mark(g: Grid, path: Pt[]) {
  for (let k = 1; k < path.length; k++) {
    const [ax, ay] = path[k - 1]
    const [bx, by] = path[k]
    const along = ay === by ? 1 : 2
    const steps = Math.round((Math.abs(bx - ax) + Math.abs(by - ay)) / G)
    for (let s = 0; s <= steps; s++) {
      const id = at(g, ax + (Math.sign(bx - ax) * s * G), ay + (Math.sign(by - ay) * s * G))
      if (id >= 0) g.runs[id] |= along
    }
  }
}

const straight = (a: Pt, b: Pt, c: Pt) => (a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])

// The path through the points, dropping those it goes straight on at.
function corners(points: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of points) {
    const n = out.length
    if (n > 0 && out[n - 1][0] === p[0] && out[n - 1][1] === p[1]) continue
    if (n > 1 && straight(out[n - 2], out[n - 1], p)) out[n - 1] = p
    else out.push(p)
  }
  return out
}

// How hard a search keeps a tube off those routed before it: strictly, a
// grid step's double from any it runs along and turning nowhere near one;
// loosely, only off their lines; or not at all, but still round pads and
// machines, which a floor too crowded for the others falls back on.
type Care = 'strict' | 'loose' | 'none'

// The cheapest tube from one of the ports `from` to one of `to`, by A* over
// the grid's points and the way a tube goes through each, or null for
// none. A tube with behind set must pass behind that y on its way, as a
// pipe round the back does, which a bit of its state notes. It keeps out of
// the throats of columns but those open to it (all, for null). It gives
// back the ports it took, so the next tube keeps CLEAR of them.
function search(g: Grid, from: Port[], to: Port[], behind: number | null, care: Care, open: Set<number> | null): { path: Pt[]; from: Port; to: Port } | null {
  const { nx, ny, runs, throats } = g
  const shut = (id: number) => g.blocked[id] === 1 || (open !== null && throats[id] !== 0 && !open.has(throats[id] - 1))
  const states = nx * ny * 8
  const { cost, parent, seen, settled } = g.work
  const round = ++g.work.round
  const costOf = (s: number) => (seen[s] === round ? cost[s] : Infinity)
  const heap = new Heap()
  // Whether a tube may not turn at the point: one routed before passes
  // through it or, strictly, through a point next to it.
  const near = (id: number) => {
    if (care === 'none') return false
    if (runs[id] !== 0) return true
    if (care === 'loose') return false
    const i = id % nx
    const j = (id - i) / nx
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = i + di
        const jj = j + dj
        if (ii >= 0 && ii < nx && jj >= 0 && jj < ny && runs[jj * nx + ii] !== 0) return true
      }
    return false
  }
  // Whether a tube going `dir` through the point would run along one
  // routed before, on its line or, strictly, on a neighbouring one.
  const along = (id: number, dir: number) => {
    if (care === 'none') return false
    const bit = dir % 2 === 0 ? 1 : 2
    if (runs[id] & bit) return true
    if (care === 'loose') return false
    const i = id % nx
    const j = (id - i) / nx
    if (dir % 2 === 0) return (j > 0 && (runs[id - nx] & bit) !== 0) || (j < ny - 1 && (runs[id + nx] & bit) !== 0)
    return (i > 0 && (runs[id - 1] & bit) !== 0) || (i < nx - 1 && (runs[id + 1] & bit) !== 0)
  }
  const crosses = (id: number, dir: number) => care !== 'none' && (runs[id] & (dir % 2 === 0 ? 2 : 1)) !== 0
  const targets = new Map<number, Port>()
  for (const t of to) {
    const id = at(g, t.ax, t.ay)
    if (id >= 0 && !shut(id)) targets.set(id, t)
  }
  if (targets.size === 0) return null
  const goals = [...targets.values()]
  // With no port to start from or reach, there is nothing to look for.
  if (goals.length === 0 || from.length === 0) return null
  // A lower bound of what is left to a port: its cost and its stub, the
  // length, by way of the line behind for a pipe round the back that hasn't
  // passed it yet, and the turns any way there takes, going `dir` now.
  const estimate = (x: number, y: number, dir: number, phase: number) => {
    const via = phase === 0 && behind !== null ? behind : y
    let best = Infinity
    for (const t of goals) {
      const length = Math.abs(t.ax - x) + Math.abs(t.ay - via) + Math.abs(y - via)
      const turns = phase === 0 ? headingTurns(dir, reverse(t.side)) : Math.max(headingTurns(dir, reverse(t.side)), placeTurns(t.ax - x, t.ay - y, dir))
      best = Math.min(best, t.cost + CLEAR + length + BEND * turns)
    }
    return best
  }
  const sources = new Map<number, Port>()
  for (const p of from) {
    const id = at(g, p.ax, p.ay)
    if (id < 0 || shut(id) || along(id, p.side)) continue
    const phase = behind === null || p.ay <= behind + 1e-9 ? 1 : 0
    const s = (id * 4 + p.side) * 2 + phase
    const c = p.cost + CLEAR + (crosses(id, p.side) ? CROSS : 0)
    if (c >= costOf(s)) continue
    cost[s] = c
    seen[s] = round
    parent[s] = -1
    sources.set(id, p)
    heap.push(c + estimate(p.ax, p.ay, p.side, phase), s)
  }
  let end = -1
  while (heap.size > 0) {
    const s = heap.pop()
    if (s >= states) {
      end = s - states
      break
    }
    if (settled[s] === round) continue
    settled[s] = round
    const phase = s & 1
    const dir = (s >> 1) & 3
    const id = s >> 3
    const t = phase === 1 ? targets.get(id) : undefined
    if (t) {
      const turn = dir !== reverse(t.side)
      if (!turn || !near(id)) heap.push(cost[s] + (turn ? BEND : 0) + t.cost + CLEAR, states + s)
    }
    const i = id % nx
    const j = (id - i) / nx
    for (let nd = 0; nd < 4; nd++) {
      if (nd === reverse(dir)) continue
      const turn = nd !== dir
      if (turn && near(id)) continue
      const qi = i + DX[nd]
      const qj = j + DY[nd]
      if (qi < 0 || qj < 0 || qi >= nx || qj >= ny) continue
      const q = qj * nx + qi
      if (shut(q) || along(q, nd)) continue
      const qy = g.y0 + qj * G
      const qphase = phase === 1 || (behind !== null && qy <= behind + 1e-9) ? 1 : 0
      const ns = (q * 4 + nd) * 2 + qphase
      const forward = behind !== null && nd % 2 === 0 ? FORWARD * G * Math.max(0, qy - behind) : 0
      const c = cost[s] + G + (turn ? BEND : 0) + (crosses(q, nd) ? CROSS : 0) + (g.hugs[q] ? HUG : 0) + forward
      if (c >= costOf(ns)) continue
      cost[ns] = c
      seen[ns] = round
      parent[ns] = s
      heap.push(c + estimate(g.x0 + qi * G, qy, nd, qphase), ns)
    }
  }
  if (end < 0) return null
  const points: Pt[] = []
  let first = -1
  for (let s = end; s >= 0; s = parent[s]) {
    const id = s >> 3
    points.push([g.x0 + (id % nx) * G, g.y0 + Math.floor(id / nx) * G])
    first = id
  }
  points.reverse()
  const a = sources.get(first)!
  const b = targets.get(end >> 3)!
  return { path: corners([[a.x, a.y], ...points, [b.x, b.y]]), from: a, to: b }
}

// How many turns at least take a tube going one way to going another, and
// to a point dx, dy off going `dir`: none straight ahead, one to the side
// or a turn away, two behind.
const headingTurns = (from: number, to: number) => (from === to ? 0 : from === reverse(to) ? 2 : 1)
function placeTurns(dx: number, dy: number, dir: number): number {
  if (dx === 0 && dy === 0) return 0
  const ahead = DX[dir] * dx + DY[dir] * dy
  const aside = DX[dir] === 0 ? dx : dy
  if (aside === 0) return ahead > 0 ? 0 : 2
  return ahead >= 0 ? 1 : 2
}

// A binary heap of states by their estimated cost, cheapest first.
class Heap {
  keys: number[] = []
  values: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, value: number) {
    const { keys, values } = this
    let k = keys.length
    keys.push(key)
    values.push(value)
    while (k > 0) {
      const up = (k - 1) >> 1
      if (keys[up] <= key) break
      keys[k] = keys[up]
      values[k] = values[up]
      k = up
    }
    keys[k] = key
    values[k] = value
  }
  pop(): number {
    const { keys, values } = this
    const top = values[0]
    const key = keys.pop()!
    const value = values.pop()!
    const n = keys.length
    if (n > 0) {
      let k = 0
      while (2 * k + 1 < n) {
        let child = 2 * k + 1
        if (child + 1 < n && keys[child + 1] < keys[child]) child++
        if (keys[child] >= key) break
        keys[k] = keys[child]
        values[k] = values[child]
        k = child
      }
      keys[k] = key
      values[k] = value
    }
    return top
  }
}

// What tubes keep off: pads with the ground in front of them their stuck
// records lie on, and machines.
const footprints = (pads: Pad[], machines: Machine[]): Rect[] => [
  ...pads.map((p) => ({ x: p.x, y: p.y, w: p.w, d: p.d + STRIP })),
  ...machines.map((m) => ({ x: m.x, y: m.y, w: m.w, d: m.d })),
]

// The sides a tube may use of a footprint when those it should are taken:
// any of a machine's, any of a pad's but its front.
const anySide = (id: string): Sides => (id.startsWith('pad:') ? { 2: 0, 3: 1, 0: 2 } : { 1: 0, 0: 0, 2: 1, 3: 1 })

// A tube to route: between which footprints, the sides each end may use,
// whether it is a pipe round the back, and how far it reaches across the
// board, the nearest routed first.
type Wanted = { from: string; to: string; back: boolean; out: Sides; into: Sides; rank: number; open: Set<number> }

// The tubes: from each pad whose records a machine takes into that machine,
// leaving the pad's back for the machine's front; from each flow's machine
// on to the pads holding the states it leaves records in, from its front or
// right into the pad's left; and from a machine to a pad before the one it
// stands behind, a pipe leaving the machine's back, running behind every
// machine and coming down into the pad's left. A pad's front is never
// used, its stuck records lying there. They are routed one by one, each
// keeping off the ones before: those into machines first, then the pipes
// round the back, which come down to the top of a pad's left, then the
// rest, the nearest first.
function routeTubes(items: (StripItem | null)[], pads: Pad[], machines: Machine[], homes: Map<string, number>, feeds: Map<number, Machine>): Tube[] {
  const rects = new Map<string, Rect>()
  pads.forEach((p) => rects.set(`pad:${p.column}`, p))
  machines.forEach((m) => rects.set(m.id, m))
  const wanted: Wanted[] = []
  for (const [i, m] of feeds)
    wanted.push({
      from: `pad:${i}`,
      to: m.id,
      back: false,
      out: { 3: 0, 0: 2, 2: 2 },
      into: { 1: 0, 0: 1.5, 2: 1.5, 3: 3 },
      rank: 0,
      open: new Set([i, homes.get(m.id) ?? i]),
    })
  for (const m of machines) {
    if (!m.flow) continue
    const home = homes.get(m.id) ?? 0
    const targets = new Set<number>()
    items.forEach((it, i) => {
      if (it && feeds.get(i) === m) for (const t of it.targets) if (t.column !== null && t.column < pads.length) targets.add(t.column)
    })
    for (const t of [...targets].sort((a, b) => a - b)) {
      const back = t < home
      wanted.push({
        from: m.id,
        to: `pad:${t}`,
        back,
        out: back ? { 3: 0 } : { 0: 0, 1: 0.5, 3: 4 },
        into: back ? { 2: 0 } : { 2: 0, 3: 3, 0: 3 },
        rank: (back ? 100 : 1000) + Math.abs(t - home),
        open: new Set([home]),
      })
    }
  }
  wanted.sort((a, b) => a.rank - b.rank)
  if (wanted.length === 0) return []
  // The tubes depend on the board's shape alone, never its records, so a
  // board asked again every few seconds while it plays routes them once.
  const shape = JSON.stringify([
    pads.map((p) => [p.x, p.y, p.w, p.d, p.column]),
    machines.map((m) => [m.id, m.x, m.y, m.w, m.d]),
    [...homes],
    wanted.map((w) => [w.from, w.to, w.back, w.rank, [...w.open]]),
  ])
  if (routed?.shape === shape) return copyTubes(routed.tubes)
  const avoid = footprints(pads, machines)
  const throats = new Map<number, Rect>()
  for (const m of machines) {
    const p = pads[homes.get(m.id) ?? 0]
    const x = Math.min(m.x, p.x)
    throats.set(p.column, { x, y: m.y, w: Math.max(m.x + m.w, p.x + p.w) - x, d: p.y + p.d - m.y })
  }
  const grid = gridOver(avoid, wanted.filter((w) => w.back).length, throats)
  // A pipe round the back passes behind every machine, by a margin.
  const behind = machines.length === 0 ? 0 : Math.floor((Math.min(...machines.map((m) => m.y)) - 1.5) / G) * G
  const taken = new Map<string, Port[]>()
  const tubes: Tube[] = []
  for (const w of wanted) {
    const a = rects.get(w.from)!
    const b = rects.get(w.to)!
    const line = w.back ? behind : null
    // Each way of keeping off the tubes before it, on the sides it should
    // use, then on any but a pad's front, should those be taken, and last
    // through other columns' throats.
    const tries: [Sides, Sides, Care, Set<number> | null][] = []
    for (const open of [w.open, null])
      for (const [out, into] of [
        [w.out, w.into],
        [anySide(w.from), anySide(w.to)],
      ])
        for (const care of ['strict', 'loose', 'none'] as const) tries.push([out, into, care, open])
    let found: ReturnType<typeof search> = null
    for (const [out, into, care, open] of tries) {
      found = search(grid, portsOf(a, out, taken.get(w.from) ?? []), portsOf(b, into, taken.get(w.to) ?? []), line, care, open)
      if (found) break
    }
    if (!found) continue
    mark(grid, found.path)
    taken.set(w.from, [...(taken.get(w.from) ?? []), found.from])
    taken.set(w.to, [...(taken.get(w.to) ?? []), found.to])
    tubes.push({ from: w.from, to: w.to, path: found.path, back: w.back })
  }
  routed = { shape, tubes: copyTubes(tubes) }
  return tubes
}

// The tubes last routed and the shape of the board they were routed on.
let routed: { shape: string; tubes: Tube[] } | null = null
const copyTubes = (tubes: Tube[]): Tube[] => tubes.map((t) => ({ ...t, path: t.path.map((p): Pt => [p[0], p[1]]) }))

// How far a point lies from a tube.
function fromPath(p: Pt, path: Pt[]): number {
  let best = Infinity
  for (let k = 1; k < path.length; k++) {
    const [ax, ay] = path[k - 1]
    const [bx, by] = path[k]
    const x = Math.max(Math.min(ax, bx), Math.min(Math.max(ax, bx), p[0]))
    const y = Math.max(Math.min(ay, by), Math.min(Math.max(ay, by), p[1]))
    best = Math.min(best, Math.hypot(p[0] - x, p[1] - y))
  }
  return best
}

// How far a point lies outside a footprint, along the farther axis; 0 in it.
const outside = (p: Pt, r: Rect) => Math.max(r.x - p[0], p[0] - (r.x + r.w), r.y - p[1], p[1] - (r.y + r.d), 0)

// Where robots and people may stand by each machine, five places the same
// however many runs go in it, so nobody moves as runs come and go: beside
// it, the sides facing the viewer first, further out where tubes crowd it,
// clear of tubes, pads, machines and each other. Robots take the first
// three, people the other two; where fewer are clear, they share them.
function standing(pads: Pad[], machines: Machine[], tubes: Tube[]): Map<string, Pt[]> {
  const avoid = footprints(pads, machines)
  const all: Pt[] = []
  const spots = new Map<string, Pt[]>()
  const want = ROBOTS_SHOWN + PEOPLE_SHOWN
  for (const m of machines) {
    const here: Pt[] = []
    for (const off of [0.9, 1.6, 2.3, 3, 3.7, 4.4, 5.1]) {
      const right = m.x + m.w + off
      const front = m.y + m.d + off
      const places: Pt[] = [
        [right, m.y + m.d - 0.6],
        [right, m.y + m.d - 1.6],
        [right, m.y + m.d - 2.6],
        [right, m.y + 0.6],
        [right, front],
        [m.x + m.w - 0.6, front],
        [m.x + m.w - 1.6, front],
        [m.x + 1.6, front],
        [m.x + 0.6, front],
        [m.x - off, m.y + m.d - 0.6],
        [m.x - off, m.y + m.d - 1.6],
        [m.x - off, m.y + 1.6],
        [m.x - off, m.y + 0.6],
        [m.x + m.w - 0.6, m.y - off],
        [m.x + m.w - 1.6, m.y - off],
        [m.x + 1.6, m.y - off],
        [m.x + 0.6, m.y - off],
      ]
      for (const p of places) {
        if (here.length >= want) break
        if (avoid.some((r) => outside(p, r) < 0.5)) continue
        if (tubes.some((t) => fromPath(p, t.path) < 0.75)) continue
        if (all.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1)) continue
        here.push(p)
        all.push(p)
      }
    }
    spots.set(m.id, here)
  }
  return spots
}

// A box in drawing px: left, top, right, bottom.
type Box = [number, number, number, number]

const meets = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

// The box a footprint standing h high takes on screen.
function boxOf(r: Rect, h: number): Box {
  return [project(r.x, r.y + r.d)[0], project(r.x, r.y, h)[1], project(r.x + r.w, r.y)[0], project(r.x + r.w, r.y + r.d)[1]]
}

// The box a label takes over its point: about as wide as a long name, as
// tall as a name and a line under it, and its pointer below the point.
const LABEL_W = 200
const LABEL_H = 62
function labelBox(label: [number, number, number]): Box {
  const [x, y] = project(label[0], label[1], label[2])
  return [x - LABEL_W / 2, y - LABEL_H, x + LABEL_W / 2, y + 8]
}

// How much room each kind of scenery takes at scale 1: across the ground,
// in world units round its foot, and on screen, in px, to each side of its
// foot, above and below it.
const SCENERY = {
  crystals: { r: 1.5, side: 80, up: 200, down: 24 },
  plant: { r: 0.9, side: 45, up: 85, down: 10 },
  rocks: { r: 1.3, side: 62, up: 36, down: 22 },
} as const

function sceneryBox(d: Decor): Box {
  const [x, y] = project(d.x, d.y)
  const s = SCENERY[d.kind]
  return [x - s.side * d.scale, y - s.up * d.scale, x + s.side * d.scale, y + s.down * d.scale]
}

// A small seeded generator of numbers in [0, 1) (mulberry32), so a board's
// scenery is the same from one look to the next.
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hundredths = (n: number) => Math.round(n * 100) / 100

// Crystals, plants and rocks on free ground round the floor, the first two
// left of it: none on a pad, a machine, the ground in front of a pad, a
// tube or where people and robots stand, nor in front of or behind a pad,
// a machine, a tube or a label on screen, nor on each other. Where they go comes
// from the seed alone and what the floor holds, never from its records, so
// they stay put as records come and go; a crowded floor widens the ground
// looked over.
function scatter(seed: number, pads: Pad[], machines: Machine[], tubes: Tube[], spots: Pt[]): Decor[] {
  if (pads.length === 0) return []
  const rand = prng(seed)
  const want = 8 + Math.floor(rand() * 7)
  const avoid = footprints(pads, machines)
  const boxes: Box[] = [
    ...pads.map((p) => boxOf({ x: p.x, y: p.y, w: p.w, d: p.d + STRIP }, p.label[2] - OVER_PILE)),
    ...machines.map((m) => boxOf(m, MACHINE_TOP)),
    ...pads.map((p) => labelBox(p.label)),
    ...machines.map((m) => labelBox(m.label)),
  ]
  const ground = avoid.map((r) => boxOf(r, 0)).reduce(union)
  // Points along every tube on screen, a quarter of a tile apart, which no
  // scenery may stand in front of, as a tall crystal clear of a tube on the
  // ground can still hide it.
  const onScreen: Pt[] = []
  for (const t of tubes) {
    for (let k = 1; k < t.path.length; k++) {
      const [ax, ay] = t.path[k - 1]
      const [bx, by] = t.path[k]
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 4))
      for (let s = 0; s <= steps; s++) onScreen.push(project(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps))
    }
  }
  const out: Decor[] = []
  for (let tries = 0; out.length < want && tries < 4000; tries++) {
    const grow = Math.floor(tries / 500) * 80
    const left = ground[0] - 160 - grow
    const right = out.length < 2 ? ground[0] + 60 : ground[2] + 160 + grow
    const sx = left + rand() * (right - left)
    const sy = ground[1] - 60 - grow + rand() * (ground[3] - ground[1] + 180 + 2 * grow)
    const roll = rand()
    const kind = roll < 0.4 ? 'crystals' : roll < 0.75 ? 'plant' : 'rocks'
    const scale = hundredths(0.7 + rand() * 0.5)
    const d: Decor = {
      kind,
      x: hundredths((sx / TILE_X + sy / TILE_Y) / 2),
      y: hundredths((sy / TILE_Y - sx / TILE_X) / 2),
      scale,
      seed: Math.floor(rand() * 1e6),
    }
    const foot: Pt = [d.x, d.y]
    const r = SCENERY[kind].r * scale
    if (avoid.some((f) => outside(foot, f) < r + 0.6)) continue
    if (tubes.some((t) => fromPath(foot, t.path) < r + 0.5)) continue
    if (spots.some((p) => Math.hypot(p[0] - d.x, p[1] - d.y) < r + 0.6)) continue
    if (out.some((o) => Math.hypot(o.x - d.x, o.y - d.y) < r + SCENERY[o.kind].r * o.scale + 0.3)) continue
    const box = sceneryBox(d)
    if (boxes.some((b) => meets(b, box))) continue
    if (onScreen.some(([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3])) continue
    out.push(d)
  }
  return out
}

// The ground a figure, or a scenery's foot, stands on.
const around = (p: Pt, r: number): Rect => ({ x: p[0] - r, y: p[1] - r, w: 2 * r, d: 2 * r })

// Whether a lies wholly behind b, so must be drawn first: further back
// along one axis where the two share some of the other, as only then can
// one hide the other.
function behind(a: Rect, b: Rect): boolean {
  const shares = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - 1e-9 && b0 < a1 - 1e-9
  return (a.x + a.w <= b.x + 1e-9 && shares(a.y, a.y + a.d, b.y, b.y + b.d)) || (a.y + a.d <= b.y + 1e-9 && shares(a.x, a.x + a.w, b.x, b.x + b.w))
}

// What stands on the floor, back to front: the pads, the stuck records
// shown by them, the machines, their robots and people, and the scenery,
// each drawn after whatever lies wholly behind it, and otherwise by the
// depth of its middle (x + y), the bigger first where two are as deep, so
// what stands by something draws over it.
function backToFront(pads: Pad[], machines: Machine[], decor: Decor[]): Drawable[] {
  const items: { drawable: Drawable; r: Rect }[] = []
  for (const pad of pads) {
    items.push({ drawable: { kind: 'pad', pad }, r: { x: pad.x, y: pad.y, w: pad.w, d: pad.d } })
    for (const crate of pad.stuck.slice(0, STUCK_SHOWN)) items.push({ drawable: { kind: 'stuck', crate }, r: { x: crate.x, y: crate.y, w: CRATE, d: CRATE } })
  }
  for (const m of machines) {
    items.push({ drawable: { kind: 'machine', machine: m }, r: { x: m.x, y: m.y, w: m.w, d: m.d } })
    for (const at of m.robots) items.push({ drawable: { kind: 'robot', at, machine: m.id }, r: around(at, 0.3) })
    for (const p of m.people) items.push({ drawable: { kind: 'person', at: p.at, alert: p.alert, machine: m.id }, r: around(p.at, 0.3) })
  }
  for (const d of decor) items.push({ drawable: { kind: 'decor', decor: d }, r: around([d.x, d.y], SCENERY[d.kind].r * d.scale * 0.7) })
  const n = items.length
  const later: number[][] = items.map(() => [])
  const waits = new Array<number>(n).fill(0)
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++)
      if (a !== b && behind(items[a].r, items[b].r)) {
        later[a].push(b)
        waits[b]++
      }
  const depth = (k: number) => items[k].r.x + items[k].r.w / 2 + items[k].r.y + items[k].r.d / 2
  const area = (k: number) => items[k].r.w * items[k].r.d
  const sooner = (a: number, b: number) => depth(a) - depth(b) || area(b) - area(a) || a - b
  const drawn = new Array<boolean>(n).fill(false)
  const order: Drawable[] = []
  for (let step = 0; step < n; step++) {
    // The shallowest of those with nothing left behind them; footprints
    // apart never wait on each other round in a ring, but should they, the
    // shallowest left goes.
    let pick = -1
    for (let k = 0; k < n; k++) if (!drawn[k] && waits[k] === 0 && (pick < 0 || sooner(k, pick) < 0)) pick = k
    if (pick < 0) for (let k = 0; k < n; k++) if (!drawn[k] && (pick < 0 || sooner(k, pick) < 0)) pick = k
    drawn[pick] = true
    order.push(items[pick].drawable)
    for (const b of later[pick]) waits[b]--
  }
  return order
}

// The box in drawing px round everything on the floor: pads with their
// piles and the stuck records by them, machines as tall as they may be,
// labels, robots and people, tubes and scenery, with a margin.
function boundsOf(pads: Pad[], machines: Machine[], tubes: Tube[], decor: Decor[]): Scene['bounds'] {
  const boxes: Box[] = []
  for (const p of pads) {
    boxes.push(boxOf({ x: p.x, y: p.y, w: p.w, d: p.d + STRIP }, p.label[2] - OVER_PILE), labelBox(p.label))
    for (const c of p.stuck.slice(0, STUCK_SHOWN)) boxes.push(boxOf({ x: c.x, y: c.y, w: CRATE, d: CRATE }, CRATE))
  }
  for (const m of machines) {
    boxes.push(boxOf(m, MACHINE_TOP - 0.4), labelBox(m.label))
    for (const at of [...m.robots, ...m.people.map((p) => p.at)]) {
      const [x, y] = project(at[0], at[1])
      boxes.push([x - 24, y - 72, x + 24, y + 8])
    }
  }
  for (const t of tubes)
    for (const p of t.path) {
      const [x, y] = project(p[0], p[1])
      boxes.push([x - 12, y - 24, x + 12, y + 12])
    }
  for (const d of decor) boxes.push(sceneryBox(d))
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  const [l, t, r, b] = boxes.reduce(union)
  const margin = 40
  const x = Math.floor(l - margin)
  const y = Math.floor(t - margin)
  return { x, y, width: Math.ceil(r + margin - x), height: Math.ceil(b + margin - y) }
}

