// What a task board's Factory view (src/factory.ts) makes of its columns:
// a pad per column with its records stacked up as crates, a machine per
// flow moving them on with the runs going in it, the robots and people by
// it, tubes between them routed round everything, scenery on free ground,
// all drawn back to front. Run with `npm test`, which needs Node 22.6 or
// later to load TypeScript.

import type { BoardFlow, CardRun, SharedRecord, TaskColumn } from '../src/api.ts'
import { strip, type StripColumn, type StripItem } from '../src/boardflows.ts'
import { CRATE, factoryScene, project, type Drawable, type Pt, type Scene } from '../src/factory.ts'

declare const process: { exitCode?: number }

let failed = 0
let checked = 0
function check(what: string, got: unknown, want: unknown) {
  checked++
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++
    console.error(`${what}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`)
  }
}
const ok = (what: string, holds: boolean) => check(what, holds, true)

// Records, runs and columns as the board's page gets them.
let nextRecord = 1
const records = (n: number, state: string): SharedRecord[] =>
  Array.from({ length: n }, () => {
    const id = nextRecord++
    return { id, content: { key: `EXAMPLE-${id}`, title: `Record ${id}` }, state, run: null, runFlow: null, updated: '2026-12-01T10:00:00Z', edited: false, editedBy: '' }
  })
const run = (flow: number, status: CardRun['status'], o: Partial<CardRun> = {}): CardRun => ({ run: 900 + flow, flow, status, ...o })

type Spec = {
  name: string
  state: string
  records?: SharedRecord[]
  matched?: number
  runs?: [SharedRecord, CardRun][]
  rests?: boolean
  problem?: TaskColumn['problem']
  struct?: number
}

const columnOf = (s: Spec): TaskColumn => ({
  name: s.name,
  struct: s.problem === 'gone' ? null : (s.struct ?? 7),
  structName: 'Ticket',
  query: s.state ? `state:"${s.state}"` : '',
  sort: '',
  flow: null,
  flowName: '',
  maxRuns: s.rests ? 0 : null,
  retry: null,
  ...(s.problem ? { problem: s.problem } : {}),
  ...(s.problem
    ? {}
    : {
        cards: {
          fields: ['key', 'title'],
          states: [],
          key: 'key',
          records: s.records ?? [],
          matched: s.matched ?? (s.records ?? []).length,
          truncated: false,
          runs: Object.fromEntries((s.runs ?? []).map(([r, cr]) => [String(r.id), cr])),
        },
      }),
})

const stripOf = (s: Spec): StripColumn => ({
  struct: s.problem ? null : (s.struct ?? 7),
  state: s.state,
  flow: null,
  rests: !!s.rests,
  shown: !s.problem,
})

const describe = (_column: number, r: SharedRecord) => {
  const c = r.content as { key: string; title: string }
  return { key: c.key, title: c.title }
}

function board(specs: Spec[], flows: Record<string, BoardFlow[]>, seed = 7): { scene: Scene; columns: TaskColumn[]; items: (StripItem | null)[] } {
  const columns = specs.map(columnOf)
  const items = strip(specs.map(stripOf), flows)
  return { scene: factoryScene(columns, items, describe, seed), columns, items }
}

const flow = (id: number, name: string, states: string[], leaves: string[]): BoardFlow => ({ id, name, states, leaves })

// A board triaging bugs: New, Triaged, In review and Done, which rests;
// reviewing sends some records back to Triaged.
const triage = flow(11, 'Triage ticket', ['new'], ['triaged'])
const fix = flow(12, 'Fix bug', ['triaged'], ['in review'])
const review = flow(13, 'Review fix', ['in review'], ['done', 'triaged'])
const fresh = records(45, 'new')
const triaged = records(12, 'triaged')
const reviewing = records(4, 'in review')
const done = records(30, 'done')
const bugs = board(
  [
    {
      name: 'New',
      state: 'new',
      records: fresh,
      matched: 260,
      runs: [
        [fresh[0], run(11, 'retrying', { retryIn: 30000 })],
        [fresh[1], run(11, 'retrying', { retryIn: 0 })],
        [fresh[2], run(11, 'retrying', { retryIn: 9000 })],
        [fresh[3], run(11, 'running')],
        [fresh[4], run(11, 'waiting')],
        // A run of a flow no machine on the floor stands for.
        [fresh[5], run(99, 'running')],
      ],
    },
    {
      name: 'Triaged',
      state: 'triaged',
      records: triaged,
      runs: [
        ...triaged.slice(0, 6).map((r): [SharedRecord, CardRun] => [r, run(12, 'running')]),
        ...triaged.slice(6, 11).map((r): [SharedRecord, CardRun] => [r, run(12, 'stuck', { why: 'failed' })]),
      ],
    },
    {
      name: 'In review',
      state: 'in review',
      records: reviewing,
      runs: [
        [reviewing[0], run(13, 'waiting')],
        [reviewing[1], run(13, 'running')],
        [reviewing[2], run(13, 'waiting')],
        [reviewing[3], run(13, 'waiting')],
      ],
    },
    { name: 'Done', state: 'done', records: done, rests: true },
  ],
  { '7': [triage, fix, review] },
)
const { scene } = bugs
const pad = (s: Scene, column: number) => s.pads[column]
const machine = (s: Scene, id: string) => s.machines.find((m) => m.id === id)!

// A pad per column, in the board's order, reading left to right on screen
// and gently descending.
check('a pad per column', scene.pads.map((p) => p.column), [0, 1, 2, 3])
check('their names and states', scene.pads.map((p) => [p.name, p.state]), [
  ['New', 'new'],
  ['Triaged', 'triaged'],
  ['In review', 'in review'],
  ['Done', 'done'],
])
const centre = (r: { x: number; y: number; w: number; d: number }) => project(r.x + r.w / 2, r.y + r.d / 2)
const screen = scene.pads.map(centre)
ok('left to right on screen', screen.every((p, k) => k === 0 || p[0] > screen[k - 1][0]))
ok('gently descending', screen.every((p, k) => k === 0 || (p[1] > screen[k - 1][1] && p[1] - screen[k - 1][1] < p[0] - screen[k - 1][0])))
check('the resting column a wider lot', scene.pads.map((p) => [p.rests, p.w > scene.pads[0].w]), [
  [false, false],
  [false, false],
  [false, false],
  [true, true],
])

// A pile is a pyramid of 30 crates at most, those tried again soon on top.
const New = pad(scene, 0)
check('a full pile', New.crates.length, 30)
check('its layers, bottom up', [0, 1, 2, 3].map((l) => New.crates.filter((c) => Math.abs(c.z - New.crates[0].z - l * CRATE) < 1e-6).length), [16, 9, 4, 1])
ok(
  'drawn bottom layer first, back to front in each',
  New.crates.every((c, k) => k === 0 || c.z > New.crates[k - 1].z + 1e-6 || (Math.abs(c.z - New.crates[k - 1].z) < 1e-6 && c.x + c.y >= New.crates[k - 1].x + New.crates[k - 1].y - 1e-6)),
)
ok('crates on the pad', New.crates.every((c) => c.x >= New.x && c.y >= New.y && c.x + CRATE <= New.x + New.w && c.y + CRATE <= New.y + New.d))
const amber = New.crates.filter((c) => c.kind === 'retrying')
check('those tried again soon in the pile', amber.map((c) => c.record.id).sort((x, y) => x - y), fresh.slice(0, 3).map((r) => r.id))
ok('on top', Math.min(...amber.map((c) => c.z)) >= Math.max(...New.crates.filter((c) => c.kind === 'queued').map((c) => c.z)))
check('and at the very top', New.crates.at(-1)?.kind, 'retrying')
check('how many it tries again soon', New.retrying, 3)
// 45 records: 2 go in its machine, 3 sit on top, 27 of the other 40 fit,
// and the board read 45 of the 260 it matched.
check('how many more it holds', New.more, 40 - 27 + (260 - 45))
check('how many in all', New.total, 260)
const stray = New.crates.find((c) => c.record.id === fresh[5].id)
check('a run of a flow off the floor stays a crate', [stray?.kind, stray?.run?.flow], ['queued', 99])
check('keys and titles as described', [stray?.key, stray?.title], [`EXAMPLE-${fresh[5].id}`, `Record ${fresh[5].id}`])

// A pile stacks up as soon as it holds a few: five crates make a pyramid
// two high in the pile's front corner, fourteen one three high, and as it
// grows every crate above the pad stands on four below it.
const piles = board(
  [5, 14, 20, 30].map((n, k) => ({ name: `Pile ${k}`, state: `s${k}`, records: records(n, `s${k}`) })),
  {},
).scene
const layersOf = (p: Scene['pads'][number]) => new Set(p.crates.map((c) => c.z.toFixed(2))).size
check('stacked as it grows', piles.pads.map(layersOf), [2, 3, 3, 4])
const standsOn = (c: { x: number; y: number; z: number }, below: { x: number; y: number; z: number }[]) =>
  below.filter((b) => Math.abs(b.z + CRATE - c.z) < 1e-6 && Math.abs(b.x - c.x) < CRATE && Math.abs(b.y - c.y) < CRATE).length === 4
ok(
  'every crate above the pad on four below',
  piles.pads.every((p) => p.crates.every((c) => c.z === p.crates[0].z || standsOn(c, p.crates))),
)
// Tried again soon, on top of a small pile too.
const small = board([{ name: 'Few', state: 'few', records: records(6, 'few') }], {}).scene
const sixth = records(6, 'few')
const retried = board([{ name: 'Few', state: 'few', records: sixth, runs: [[sixth[0], run(1, 'retrying', { retryIn: 0 })]] }], {}).scene.pads[0]
check('a small pile the same shape', retried.crates.map((c) => c.z).sort(), small.pads[0].crates.map((c) => c.z).sort())
check('one tried again soon at its top', retried.crates.find((c) => c.kind === 'retrying')?.z, Math.max(...retried.crates.map((c) => c.z)))
const corner = piles.pads[1]
ok('the small pyramid in the front corner', Math.min(...corner.crates.map((c) => c.x)) > corner.x + (corner.w - CRATE - 3 * 1.03) / 2 + 0.5)

// Stuck records lie by the pad.
const Triaged = pad(scene, 1)
check('stuck records by the pad', Triaged.stuck.map((c) => [c.record.id, c.kind]), triaged.slice(6, 11).map((r) => [r.id, 'stuck']))
ok('lying on the ground in front of it', Triaged.stuck.every((c) => c.z === 0 && c.y >= Triaged.y + Triaged.d && c.x >= Triaged.x - 1e-6))
check('the rest of its records stack up', Triaged.crates.map((c) => c.record.id), [triaged[11].id])
check('four stuck drawn', scene.drawables.filter((d) => d.kind === 'stuck').length, 4)

// A resting column's records stand in a block.
const Done = pad(scene, 3)
check('a block of resting crates', [Done.crates.length, Done.crates.every((c) => c.kind === 'resting'), Done.more, Done.total], [24, true, 6, 30])
check('two layers of four by three', [...new Set(Done.crates.map((c) => c.z.toFixed(2)))].length, 2)

// A machine for each flow, behind the first column it takes from.
check('a machine per flow', scene.machines.map((m) => [m.id, m.name, m.variant, m.flow?.id]), [
  ['flow:11', 'Triage ticket', 0, 11],
  ['flow:12', 'Fix bug', 1, 12],
  ['flow:13', 'Review fix', 2, 13],
])
for (const [k, m] of scene.machines.entries()) {
  const p = scene.pads[k]
  ok(`${m.name} behind its pad`, m.y + m.d < p.y && m.x >= p.x && m.x + m.w <= p.x + p.w)
  ok(`${m.name} up and to the right of it on screen, short of the next`, centre(m)[0] > centre(p)[0] && centre(m)[1] < centre(p)[1] && centre(m)[0] < screen[k + 1][0])
}
check(
  'runs going in Triage ticket',
  machine(scene, 'flow:11').orbs.map((o) => [o.record.id, o.waiting, o.column]),
  [
    [fresh[3].id, false, 0],
    [fresh[4].id, true, 0],
  ],
)
const Fix = machine(scene, 'flow:12')
check('four of six runs in Fix bug shown', [Fix.orbs.map((o) => o.record.id), Fix.more], [triaged.slice(0, 4).map((r) => r.id), 2])
check('robots for runs at work, three at most', [Fix.robots.length, Fix.people.length], [3, 0])
const Review = machine(scene, 'flow:13')
check('people for runs waiting, two at most', [Review.robots.length, Review.people.length, Review.people.every((p) => p.alert)], [1, 2, true])
check('Triage ticket’s', [machine(scene, 'flow:11').robots.length, machine(scene, 'flow:11').people.length], [1, 1])
check('every run counted, at work and waiting, shown or not', [Fix.running, Fix.waiting, Review.running, Review.waiting], [6, 0, 1, 3])

// What holds of every floor: tubes run along the axes between the sides
// of what they join, round every pad and machine and never along each
// other; things draw after what lies behind them; scenery stands on free
// ground; the bounds hold it all.
type Rect = { x: number; y: number; w: number; d: number }
const rectOf = (s: Scene, id: string): Rect => (id.startsWith('pad:') ? s.pads[Number(id.slice(4))] : machine(s, id))
const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]
// The side of the footprint the point lies on, by the way leaving it there.
function sideOf(r: Rect, [x, y]: Pt): number {
  const inX = x > r.x && x < r.x + r.w
  const inY = y > r.y && y < r.y + r.d
  if (x === r.x + r.w && inY) return 0
  if (y === r.y + r.d && inX) return 1
  if (x === r.x && inY) return 2
  if (y === r.y && inX) return 3
  return -1
}
const dirOf = (a: Pt, b: Pt) => DIRS.findIndex(([dx, dy]) => Math.sign(b[0] - a[0]) === dx && Math.sign(b[1] - a[1]) === dy)
const segments = (p: Pt[]) => p.slice(1).map((q, k): [Pt, Pt] => [p[k], q])
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1))
function through([a, b]: [Pt, Pt], r: Rect): boolean {
  if (a[1] === b[1]) return a[1] > r.y && a[1] < r.y + r.d && overlap(a[0], b[0], r.x, r.x + r.w) > 1e-9
  return a[0] > r.x && a[0] < r.x + r.w && overlap(a[1], b[1], r.y, r.y + r.d) > 1e-9
}
const fromPath = (p: Pt, path: Pt[]) =>
  Math.min(
    ...segments(path).map(([a, b]) => {
      const x = Math.max(Math.min(a[0], b[0]), Math.min(Math.max(a[0], b[0]), p[0]))
      const y = Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), p[1]))
      return Math.hypot(p[0] - x, p[1] - y)
    }),
  )
const outside = (p: Pt, r: Rect) => Math.max(r.x - p[0], p[0] - (r.x + r.w), r.y - p[1], p[1] - (r.y + r.d), 0)
function footOf(d: Drawable): Rect {
  const around = (p: Pt, r: number) => ({ x: p[0] - r, y: p[1] - r, w: 2 * r, d: 2 * r })
  if (d.kind === 'pad') return d.pad
  if (d.kind === 'machine') return d.machine
  if (d.kind === 'stuck') return { x: d.crate.x, y: d.crate.y, w: CRATE, d: CRATE }
  if (d.kind === 'decor') return around([d.decor.x, d.decor.y], 0.5)
  return around(d.at, 0.3)
}
function behind(a: Rect, b: Rect): boolean {
  return (a.x + a.w <= b.x && overlap(a.y, a.y + a.d, b.y, b.y + b.d) > 1e-9) || (a.y + a.d <= b.y && overlap(a.x, a.x + a.w, b.x, b.x + b.w) > 1e-9)
}

function tubesHold(what: string, s: Scene) {
  const rects: Rect[] = [...s.pads, ...s.machines]
  for (const t of s.tubes) {
    const name = `${what}: ${t.from} to ${t.to}`
    const p = t.path
    ok(`${name} runs along the axes`, p.length >= 2 && segments(p).every(([a, b]) => (a[0] === b[0]) !== (a[1] === b[1])))
    const out = sideOf(rectOf(s, t.from), p[0])
    const into = sideOf(rectOf(s, t.to), p[p.length - 1])
    ok(`${name} leaves a side of its start square on`, out >= 0 && dirOf(p[0], p[1]) === out)
    ok(`${name} enters a side of its end square on`, into >= 0 && dirOf(p[p.length - 2], p[p.length - 1]) === (into + 2) % 4)
    ok(`${name} keeps off pads’ fronts`, !(t.from.startsWith('pad:') && out === 1) && !(t.to.startsWith('pad:') && into === 1))
    ok(`${name} crosses no pad or machine`, segments(p).every((seg) => rects.every((r) => !through(seg, r))))
  }
  s.tubes.forEach((t, i) =>
    s.tubes.slice(i + 1).forEach((u) => {
      const close = segments(t.path).some(([a, b]) =>
        segments(u.path).some(([c, e]) => {
          if (a[1] === b[1] && c[1] === e[1]) return Math.abs(a[1] - c[1]) < 0.8 && overlap(a[0], b[0], c[0], e[0]) > 1e-9
          if (a[0] === b[0] && c[0] === e[0]) return Math.abs(a[0] - c[0]) < 0.8 && overlap(a[1], b[1], c[1], e[1]) > 1e-9
          return false
        }),
      )
      ok(`${what}: ${t.from} to ${t.to} and ${u.from} to ${u.to} don’t run along each other`, !close)
    }),
  )
  const top = Math.min(...s.machines.map((m) => m.y))
  for (const t of s.tubes.filter((t) => t.back)) ok(`${what}: ${t.from} to ${t.to} runs behind every machine`, Math.min(...t.path.map((p) => p[1])) <= top - 1.5)
}

function floorHolds(what: string, s: Scene) {
  tubesHold(what, s)
  const rects: Rect[] = [...s.pads, ...s.machines]
  const want =
    s.pads.length +
    s.machines.length +
    s.pads.reduce((n, p) => n + Math.min(4, p.stuck.length), 0) +
    s.machines.reduce((n, m) => n + m.robots.length + m.people.length, 0)
  const decor = s.drawables.flatMap((d) => (d.kind === 'decor' ? [d.decor] : []))
  check(`${what}: everything drawn once`, s.drawables.length, want + decor.length)
  const wrong = s.drawables.flatMap((a, i) =>
    s.drawables
      .slice(i + 1)
      .filter((b) => behind(footOf(b), footOf(a)))
      .map((b) => `${a.kind} before ${b.kind}`),
  )
  check(`${what}: drawn back to front`, wrong, [])
  ok(`${what}: 8 to 14 pieces of scenery`, decor.length >= 8 && decor.length <= 14)
  const labels = [...s.pads.map((p) => p.label), ...s.machines.map((m) => m.label)].map((l) => project(l[0], l[1], l[2]))
  for (const d of decor) {
    const foot: Pt = [d.x, d.y]
    const [sx, sy] = project(d.x, d.y)
    ok(`${what}: ${d.kind} at ${d.x},${d.y} on free ground`, rects.every((r) => outside(foot, r) >= 0.5) && s.tubes.every((t) => fromPath(foot, t.path) >= 0.5))
    ok(`${what}: ${d.kind} at ${d.x},${d.y} clear of labels`, labels.every(([lx, ly]) => Math.abs(sx - lx) > 100 || sy < ly - 62 || sy > ly + 8))
  }
  ok(`${what}: scenery left of the floor`, decor.some((d) => project(d.x, d.y)[0] < Math.min(...s.pads.map((p) => project(p.x, p.y + p.d)[0]))))
  for (const m of s.machines)
    for (const at of [...m.robots, ...m.people.map((p) => p.at)]) {
      ok(`${what}: one by ${m.id} at ${at} clear of pads, machines and tubes`, rects.every((r) => outside(at, r) >= 0.4) && s.tubes.every((t) => fromPath(at, t.path) >= 0.6))
      ok(`${what}: one by ${m.id} at ${at} beside it`, outside(at, m) <= 4)
    }
  const b = s.bounds
  const inside = ([x, y]: Pt) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height
  const corners = (r: Rect, z: number): Pt[] => [project(r.x, r.y, z), project(r.x + r.w, r.y, z), project(r.x + r.w, r.y + r.d, z), project(r.x, r.y + r.d, z)]
  ok(
    `${what}: the bounds hold pads, machines, labels and scenery`,
    [
      ...s.pads.flatMap((p) => corners(p, 0)),
      ...s.machines.flatMap((m) => [...corners(m, 0), ...corners(m, 7)]),
      ...labels.flatMap(([x, y]): Pt[] => [
        [x - 100, y - 60],
        [x + 100, y - 60],
      ]),
      ...decor.map((d) => project(d.x, d.y)),
    ].every(inside),
  )
}

floorHolds('bugs', scene)
check(
  'the tubes',
  scene.tubes.map((t) => [t.from, t.to, t.back]).sort(),
  [
    ['flow:11', 'pad:1', false],
    ['flow:12', 'pad:2', false],
    ['flow:13', 'pad:1', true],
    ['flow:13', 'pad:3', false],
    ['pad:0', 'flow:11', false],
    ['pad:1', 'flow:12', false],
    ['pad:2', 'flow:13', false],
  ],
)
const intoMachine = scene.tubes.find((t) => t.from === 'pad:0')!
check('a pad’s records go out its back into its machine’s front', [sideOf(New, intoMachine.path[0]), sideOf(machine(scene, 'flow:11'), intoMachine.path.at(-1)!)], [3, 1])
const sentBack = scene.tubes.find((t) => t.back)!
check('a pipe round the back leaves its machine’s back into the pad’s left', [sideOf(Review, sentBack.path[0]), sideOf(Triaged, sentBack.path.at(-1)!)], [3, 2])

// The same seed, the same floor; another seed, other scenery on it.
check('the same seed, the same floor', JSON.stringify(factoryScene(bugs.columns, bugs.items, describe, 7)), JSON.stringify(scene))
const other = factoryScene(bugs.columns, bugs.items, describe, 8)
check('another seed, the same pads, machines and tubes', JSON.stringify([other.pads, other.machines, other.tubes]), JSON.stringify([scene.pads, scene.machines, scene.tubes]))
ok('another seed, other scenery', JSON.stringify(other.drawables.filter((d) => d.kind === 'decor')) !== JSON.stringify(scene.drawables.filter((d) => d.kind === 'decor')))
floorHolds('bugs, another seed', other)
// Tubes routed once for a board's shape are handed out as copies, so what
// one scene's drawer does to them never reaches the next.
other.tubes[0].path[0][0] += 100
check('each scene its own tubes', JSON.stringify(factoryScene(bugs.columns, bugs.items, describe, 8).tubes), JSON.stringify(scene.tubes))

// A board of articles: two flows take Ideas, so none starts; one flow
// takes both Draft and Rework, leaving them Ready or back in Draft; a
// column whose struct is in the trash; one holding no single state.
const write = flow(21, 'Write draft', ['idea'], ['draft'])
const outline = flow(22, 'Outline', ['idea'], ['draft'])
const polish = flow(23, 'Polish', ['draft', 'rework'], ['ready', 'draft'])
const ideas = records(3, 'idea')
const drafts = records(2, 'draft')
const rework = records(2, 'rework')
const articles = board(
  [
    { name: 'Ideas', state: 'idea', records: ideas, runs: [[ideas[0], run(21, 'running')]] },
    { name: 'Draft', state: 'draft', records: drafts },
    { name: 'Broken', state: 'draft', problem: 'trash' },
    { name: 'Rework', state: 'rework', records: rework, runs: [[rework[1], run(23, 'running')]] },
    { name: 'Ready', state: 'ready', records: records(5, 'ready'), rests: true },
    { name: 'Anything', state: '', records: records(2, 'ready') },
  ],
  { '7': [write, outline, polish] },
  42,
)
const a = articles.scene
floorHolds('articles', a)
check('a machine for the column several flows take, and one per flow', a.machines.map((m) => [m.id, m.name, m.flow?.id ?? null, m.conflict ?? null]), [
  ['conflict:0', 'Pick a flow', null, ['Write draft', 'Outline']],
  ['flow:23', 'Polish', 23, null],
])
check('the flow taking two columns behind the first', [a.machines[1].x - a.pads[1].x, a.machines[1].y < a.pads[1].y], [0.5, true])
check(
  'the tubes',
  a.tubes.map((t) => [t.from, t.to, t.back]).sort(),
  [
    ['flow:23', 'pad:1', false],
    ['flow:23', 'pad:4', false],
    ['pad:0', 'conflict:0', false],
    ['pad:1', 'flow:23', false],
    ['pad:3', 'flow:23', false],
  ],
)
check(
  'a run of a flow that starts nothing here stays a crate',
  ideas.map((r) => a.pads[0].crates.find((c) => c.record.id === r.id)?.run?.flow ?? null),
  [21, null, null],
)
check('a run of the flow taking two columns goes in its machine', a.machines[1].orbs.map((o) => [o.column, o.record.id]), [[3, rework[1].id]])
const broken = a.pads[2]
check('a column with a problem an empty pad saying so', [broken.problem, broken.crates.length, broken.stuck.length, broken.more, broken.total], ['trash', 0, 0, 0, 0])
check('a column holding no single state a pad of its own', [a.pads[5].state, a.pads[5].crates.length], ['', 2])
check('one resting a lot', [a.pads[4].rests, a.pads[4].crates.map((c) => c.kind)], [true, ['resting', 'resting', 'resting', 'resting', 'resting']])

// A floor of no columns is empty.
check('no columns, no floor', factoryScene([], [], describe, 1), { pads: [], machines: [], tubes: [], drawables: [], bounds: { x: 0, y: 0, width: 0, height: 0 } })

// A long board of six columns, each sending some records two back.
const states = ['one', 'two', 'three', 'four', 'five', 'six', 'seven']
const long = states.map((s, i) => flow(30 + i, `Step ${i + 1}`, [s], i + 1 < states.length ? [states[i + 1], ...(i >= 2 ? [states[i - 2]] : [])] : []))
const many = board(
  states.map((s, i) => ({ name: s, state: s, records: records(3 + i, s), rests: i === states.length - 1 })),
  { '7': long },
  3,
)
floorHolds('a long board', many.scene)
check('a long board’s pipes round the back', many.scene.tubes.filter((t) => t.back).length, 4)

console.log(`factory: ${checked - failed} of ${checked} checks passed`)
if (failed > 0) process.exitCode = 1
