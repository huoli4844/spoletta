import type { FlowRunDetail, RunObject, RunStep } from './api'

// Two runs of a flow side by side; see RunCompare.tsx. Their steps are
// matched by process, the process's id or, for one deleted before ids were
// kept, its name. A process's steps in one run go beside those in the other
// that took just the same, such as the same item of a list, which items
// going at once may start in another order; the rest in the order they
// started, its first try against the other's first, and so on. What objects
// they ended with is each object's last value in each run. The lines of two
// texts told apart serve a record's history too, field by field (the end
// of this file).

// A process and its steps in either run, in the order the processes first
// started in the first run, then those only the second ran.
export type ProcessPair = { key: string; name: string; kind: RunStep['kind']; a: RunStep[]; b: RunStep[] }

// An object's last value in either run, absent from one that had none.
export type ObjectPair = { key: string; name: string; a?: RunObject; b?: RunObject }

// Steps a re-run copied, and the one holding what the API gave a run, ran
// nothing; what they hold shows among the objects.
const ran = (s: RunStep) => s.kind !== 'copied' && s.kind !== 'input'

const processKey = (s: RunStep) => (s.process !== null ? `#${s.process}` : s.processName)
const objectKey = (o: RunObject) => (o.object !== null ? `#${o.object}` : o.name)

export function pairProcesses(a: FlowRunDetail, b: FlowRunDetail): ProcessPair[] {
  const pairs = new Map<string, ProcessPair>()
  const add = (s: RunStep, side: 'a' | 'b') => {
    const key = processKey(s)
    let p = pairs.get(key)
    if (!p) {
      p = { key, name: s.processName, kind: s.kind, a: [], b: [] }
      pairs.set(key, p)
    }
    p[side].push(s)
  }
  a.steps.filter(ran).forEach((s) => add(s, 'a'))
  b.steps.filter(ran).forEach((s) => add(s, 'b'))
  return [...pairs.values()]
}

export function pairObjects(a: FlowRunDetail, b: FlowRunDetail): ObjectPair[] {
  const pairs = new Map<string, ObjectPair>()
  const add = (o: RunObject, side: 'a' | 'b') => {
    const key = objectKey(o)
    const p = pairs.get(key) ?? { key, name: o.name }
    // In the order they were made, so the last one stays.
    p[side] = o
    pairs.set(key, p)
  }
  a.objects.forEach((o) => add(o, 'a'))
  b.objects.forEach((o) => add(o, 'b'))
  return [...pairs.values()]
}

// A process's steps of either run side by side, in the order those of the
// first started, then the second's left over; a turn lacks a side where one
// ran it fewer times.
export function pairSteps(a: RunStep[], b: RunStep[]): { a?: RunStep; b?: RunStep }[] {
  const took = (s: RunStep) => JSON.stringify(s.inputs.map((i) => [i.name, i.state, i.content]))
  const left = [...b]
  const turns: { a?: RunStep; b?: RunStep }[] = a.map((s) => {
    const same = left.findIndex((o) => took(o) === took(s))
    return same < 0 ? { a: s } : { a: s, b: left.splice(same, 1)[0] }
  })
  for (const t of turns) if (!t.b && left.length > 0) t.b = left.shift()
  return [...turns, ...left.map((s) => ({ b: s }))]
}

// What a process's steps came to, to tell at a glance whether it went the
// same way in both runs: each step's status in turn.
export const outcomeOf = (steps: RunStep[]) => steps.map((s) => s.status).join(',')

// A line of a text compared with another: in both, or only in this one.
export type DiffLine = { text: string; differs: boolean }

// Beyond this many pairs of lines to weigh, texts are told apart as a whole.
const DIFF_LIMIT = 4_000_000

// The lines of two texts, each marked where the other lacks it, as the
// longest run of lines they share leaves them.
export function diffLines(a: string, b: string): { a: DiffLine[]; b: DiffLine[] } {
  const x = a.split('\n')
  const y = b.split('\n')
  // What they start and end with alike needs no weighing.
  let head = 0
  while (head < x.length && head < y.length && x[head] === y[head]) head++
  let tail = 0
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  const xs = x.slice(head, x.length - tail)
  const ys = y.slice(head, y.length - tail)
  const same = (l: string) => ({ text: l, differs: false })
  const differ = (l: string) => ({ text: l, differs: true })
  const wrap = (mid: { a: DiffLine[]; b: DiffLine[] }) => ({
    a: [...x.slice(0, head).map(same), ...mid.a, ...x.slice(x.length - tail).map(same)],
    b: [...y.slice(0, head).map(same), ...mid.b, ...y.slice(y.length - tail).map(same)],
  })
  if (xs.length * ys.length > DIFF_LIMIT) return wrap({ a: xs.map(differ), b: ys.map(differ) })

  // lengths[i][j]: the longest run of lines xs[i:] and ys[j:] share.
  const lengths = Array.from({ length: xs.length + 1 }, () => new Uint32Array(ys.length + 1))
  for (let i = xs.length - 1; i >= 0; i--)
    for (let j = ys.length - 1; j >= 0; j--)
      lengths[i][j] = xs[i] === ys[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1])
  const mid = { a: [] as DiffLine[], b: [] as DiffLine[] }
  let i = 0
  let j = 0
  while (i < xs.length && j < ys.length) {
    if (xs[i] === ys[j]) {
      mid.a.push(same(xs[i++]))
      mid.b.push(same(ys[j++]))
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) mid.a.push(differ(xs[i++]))
    else mid.b.push(differ(ys[j++]))
  }
  while (i < xs.length) mid.a.push(differ(xs[i++]))
  while (j < ys.length) mid.b.push(differ(ys[j++]))
  return wrap(mid)
}

// A line of a prompt beside its rewrite: kept, taken out or put in.
export type ChangedLine = { mark: ' ' | '-' | '+'; text: string }

// The two prompts as one list of lines, those taken out before those put in
// where they differ, in the order the longest run of lines they share
// leaves them.
export function unified(before: string, after: string): ChangedLine[] {
  const { a, b } = diffLines(before, after)
  const out: ChangedLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    while (i < a.length && a[i].differs) out.push({ mark: '-', text: a[i++].text })
    while (j < b.length && b[j].differs) out.push({ mark: '+', text: b[j++].text })
    if (i < a.length && j < b.length) {
      out.push({ mark: ' ', text: b[j].text })
      i++
      j++
    } else {
      // What is left on one side alone differs.
      while (i < a.length) out.push({ mark: '-', text: a[i++].text })
      while (j < b.length) out.push({ mark: '+', text: b[j++].text })
    }
  }
  return out
}

// A JSON value's fields, if it is an object with any; else null.
export function fieldsOf(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text)
    return v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// A field's value as it reads: text as it is, anything else as JSON.
export const fieldText = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v, null, 2))

// A change of a shared record, field by field, as its history shows it
// (RecordHistory.tsx): each field's value before and after as lines, those
// taken out before those put in, the words that differ marked inside a
// line changed rather than replaced, and long stretches of lines alike
// folded. A value other than text is written as JSON, pretty and with its
// keys in order, so the same value reads the same on either side and a list
// growing by an item differs by that item's lines alone.

// A piece of a line, marked where it differs from the line it replaced.
export type Piece = { text: string; changed: boolean }

// A line of a field's change: kept, taken out or put in, in pieces; or the
// field as it was or became, without a value (none) or with empty text.
export type FieldLine = { mark: ' ' | '-' | '+'; pieces: Piece[]; blank?: 'none' | 'empty' }

// A line shown, or a stretch of them folded away until asked for.
export type FieldRow = FieldLine | { fold: FieldLine[] }

// What a change did to a field, said in a word or two (set, cleared, items
// of a list added or taken out, changed) and whether that put something in
// or took it out; whether its values read as prose rather than as code or
// keys; and its lines.
export type FieldDiff = { what: string; tone: 'added' | 'removed' | 'changed'; prose: boolean; rows: FieldRow[] }

// Lines alike kept beside each change; a stretch longer than these either
// side is folded.
const CONTEXT = 2
// Lines of a value set or cleared shown before the rest is folded.
const SHOWN = 12
// Below this share of the characters two lines have in common, they read
// as one replacing the other, and no words are marked.
const ALIKE = 0.4

const isBlank = (v: unknown) => v === undefined || v === ''

// A JSON value with the keys of everything in it in order.
function ordered(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordered)
  if (v !== null && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, ordered((v as Record<string, unknown>)[k])]),
    )
  return v
}

// A value as its change shows it: text as it is, but quoted as JSON beside
// a value that isn't text, so "1" and 1 tell apart; anything else as JSON.
function written(v: unknown, other: unknown): string {
  if (typeof v === 'string' && (typeof other === 'string' || other === undefined)) return v
  return JSON.stringify(ordered(v), null, 2)
}

// A line's words, the spaces between them and its other characters one by one.
const tokens = (line: string) => line.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []

// A line's tokens as pieces, neighbours alike joined, a space between two
// changed words changed with them.
function pieces(ls: DiffLine[]): Piece[] {
  const out: Piece[] = []
  ls.forEach((l, i) => {
    const between = l.text.trim() === '' && i > 0 && i < ls.length - 1 && ls[i - 1].differs && ls[i + 1].differs
    const changed = l.differs || between
    const last = out[out.length - 1]
    if (last && last.changed === changed) last.text += l.text
    else out.push({ text: l.text, changed })
  })
  return out
}

// Two lines, each in pieces marked where the other lacks them, word by
// word; none when they share too little for marks to help.
export function changedWords(a: string, b: string): { a: Piece[]; b: Piece[] } | null {
  const x = tokens(a)
  const y = tokens(b)
  if (x.length === 0 || y.length === 0) return null
  const d = diffLines(x.join('\n'), y.join('\n'))
  const weigh = (ls: DiffLine[], differs: boolean) => ls.reduce((n, l) => n + (l.differs === differs ? l.text.trim().length : 0), 0)
  const same = weigh(d.a, false) + weigh(d.b, false)
  const all = same + weigh(d.a, true) + weigh(d.b, true)
  if (all === 0 || same / all < ALIKE) return null
  return { a: pieces(d.a), b: pieces(d.b) }
}

const whole = (mark: '-' | '+', text: string): FieldLine[] => text.split('\n').map((t) => ({ mark, pieces: [{ text: t, changed: false }] }))

// A value set or cleared, its first lines and the rest folded.
const firstLines = (lines: FieldLine[]): FieldRow[] =>
  lines.length > SHOWN ? [...lines.slice(0, SHOWN - 2), { fold: lines.slice(SHOWN - 2) }] : lines

// Stretches of lines alike folded, but for CONTEXT lines beside a change;
// a fold hides two lines at least.
function foldAlike(lines: FieldLine[]): FieldRow[] {
  const rows: FieldRow[] = []
  for (let i = 0; i < lines.length; ) {
    if (lines[i].mark !== ' ') {
      rows.push(lines[i++])
      continue
    }
    let j = i
    while (j < lines.length && lines[j].mark === ' ') j++
    const run = lines.slice(i, j)
    const head = i === 0 ? 0 : CONTEXT
    const tail = j === lines.length ? 0 : CONTEXT
    if (run.length - head - tail >= 2) rows.push(...run.slice(0, head), { fold: run.slice(head, run.length - tail) }, ...run.slice(run.length - tail))
    else rows.push(...run)
    i = j
  }
  return rows
}

// Two values' lines, those taken out before those put in, each taken out
// beside the one put in in its place marked word by word.
function changedLines(a: string, b: string): FieldRow[] {
  if (a === b) return [...whole('-', a), ...whole('+', b)]
  const all = unified(a, b)
  const lines: FieldLine[] = []
  for (let i = 0; i < all.length; ) {
    if (all[i].mark === ' ') {
      lines.push({ mark: ' ', pieces: [{ text: all[i++].text, changed: false }] })
      continue
    }
    const out: string[] = []
    const put: string[] = []
    while (i < all.length && all[i].mark === '-') out.push(all[i++].text)
    while (i < all.length && all[i].mark === '+') put.push(all[i++].text)
    const words = out.map((t, j) => (j < put.length ? changedWords(t, put[j]) : null))
    out.forEach((t, j) => lines.push({ mark: '-', pieces: words[j]?.a ?? [{ text: t, changed: false }] }))
    put.forEach((t, j) => lines.push({ mark: '+', pieces: words[j]?.b ?? [{ text: t, changed: false }] }))
  }
  return foldAlike(lines)
}

// What a change did to a field it changed from before to after, either
// absent when the record had no such field.
export function fieldDiff(before: unknown, after: unknown): FieldDiff {
  const text = (v: unknown) => typeof v === 'string' || v === undefined
  const prose = text(before) && text(after) && [before, after].some((v) => typeof v === 'string' && /\s/.test(v.trim()))
  const blank = (mark: '-' | '+', v: unknown): FieldLine => ({ mark, pieces: [], blank: v === undefined ? 'none' : 'empty' })
  if (isBlank(before) && isBlank(after)) return { what: 'changed', tone: 'changed', prose, rows: [blank('-', before), blank('+', after)] }
  if (isBlank(before)) return { what: 'set', tone: 'added', prose, rows: [blank('-', before), ...firstLines(whole('+', written(after, undefined)))] }
  if (isBlank(after)) return { what: 'cleared', tone: 'removed', prose, rows: [...firstLines(whole('-', written(before, undefined))), blank('+', after)] }
  let what = 'changed'
  let tone: FieldDiff['tone'] = 'changed'
  if (Array.isArray(before) && Array.isArray(after) && before.length !== after.length) {
    const n = after.length - before.length
    what = `${Math.abs(n)} item${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'added' : 'taken out'}`
    tone = n > 0 ? 'added' : 'removed'
  }
  return { what, tone, prose, rows: changedLines(written(before, after), written(after, before)) }
}
