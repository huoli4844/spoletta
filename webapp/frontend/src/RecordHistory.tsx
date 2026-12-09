import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getRecordChanges, type FieldChange, type RecordChange, type RecordChanges } from './api'
import { byHandPhrase, FiringLine } from './Behaviours'
import { fieldDiff, type FieldLine, type FieldRow } from './compare'
import { AgentIcon, ConnectorIcon, FlowIcon, HumanIcon, LockIcon, PencilIcon, ScriptIcon, TableIcon } from './icons'
import { formatTime } from './Runs'
import { pageHash } from './address'

// A shared record's history in its dialog, newest first along a line, each
// change's dot on it showing what made it: the state it moved from and to,
// what made it (a process of a run, linked to the run, inside a
// procedure's run if one made it, decided by whom, or a person by hand),
// when, each field it changed as the lines taken out and put in, words
// marked where a line changed (fieldDiff in compare.ts), and the behaviours
// of its struct it fired, as they ran or why they didn't, with the whole
// record as it stood then a click away. Over it, the record's state now and
// how many changes it had since it began, and whether to show only those
// changing fields; only the list scrolls. See record_changes.go.

const isFields = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

// The icon of what made a change: the kind of its process, a person by
// hand, or a flow the person doesn't see.
function originIcon(c: RecordChange) {
  if (c.run === null) return <PencilIcon />
  if (c.hidden) return <LockIcon />
  switch (c.processKind) {
    case 'agent':
      return <AgentIcon />
    case 'script':
      return <ScriptIcon />
    case 'connector':
      return <ConnectorIcon />
    case 'human':
      return <HumanIcon />
  }
  return <FlowIcon />
}

// What made a change, as one line: its process and flow, the run, the
// procedure's run inside it and who decided it; or by hand, by whom.
function Origin({ c, onNavigate }: { c: RecordChange; onNavigate: () => void }) {
  const run = (id: number, flow: number | null) =>
    flow !== null ? (
      <a href={pageHash(`#/flows/${flow}/runs/${id}`)} title="Open the run on its flow's board" onClick={onNavigate}>
        run #{id}
      </a>
    ) : (
      <>run #{id}</>
    )
  const by = c.by && <strong>{c.by}</strong>
  let what: ReactNode
  if (c.run === null) {
    what = c.kind === 'found' ? <>As it stood then{by && <>, corrected by hand by {by}</>}</> : <>By hand{by && <> · {by}</>}</>
  } else if (c.hidden) {
    what = <>Run #{c.run}, of a flow you don’t see</>
  } else {
    what = (
      <>
        {c.kind === 'found' && 'As it stood then, last moved by '}
        {c.process !== '' && <strong>{c.process}</strong>}
        {c.process !== '' && c.flowName !== '' && ' · '}
        {c.flowName}
        {(c.process !== '' || c.flowName !== '') && ' · '}
        {run(c.run, c.flow)}
        {c.inner !== null && (
          <>
            {' '}
            · in {c.innerFlowName || 'a flow you don’t see'}, {run(c.inner, c.innerFlow)}
          </>
        )}
        {c.processKind === 'human' && by && <> · decided by {by}</>}
      </>
    )
  }
  return <div className="record-history-origin">{what}</div>
}

// A value cut to three lines, with a button showing all of it when it is
// longer.
function Clamped({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1)
  }, [children, open])
  return (
    <span className="record-history-cell">
      <span ref={ref} className={`${className}${open ? '' : ' clamped'}`}>
        {children}
      </span>
      {long && (
        <button type="button" className="link-button record-history-more" onClick={() => setOpen((o) => !o)}>
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </span>
  )
}

// A value as it reads: text as it is, anything else as JSON, on one line
// when short.
function textOf(v: unknown): string {
  if (typeof v === 'string') return v
  const line = JSON.stringify(v)
  return line.length <= 60 ? line : JSON.stringify(v, null, 2)
}

// A line of a field's change, its mark in the gutter and the words that
// changed marked in it; screen readers hear whether it was taken out or put in.
function Line({ line }: { line: FieldLine }) {
  const side = line.mark === '-' ? ' taken' : line.mark === '+' ? ' put' : ''
  return (
    <div className={`record-diff-line${side}`}>
      <span className="record-diff-mark" aria-hidden="true">
        {line.mark === '-' ? '−' : line.mark === '+' ? '+' : ''}
      </span>
      <span className="record-diff-text">
        {line.mark !== ' ' && <span className="visually-hidden">{line.mark === '-' ? 'was: ' : 'now: '}</span>}
        {line.blank ? (
          <span className="record-diff-blank">{line.blank}</span>
        ) : (
          line.pieces.map((p, i) => (p.changed ? <mark key={i}>{p.text}</mark> : p.text))
        )}
      </span>
    </div>
  )
}

// A field's lines, each fold opening in place.
function Lines({ rows }: { rows: FieldRow[] }) {
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set())
  return (
    <>
      {rows.flatMap((r, i) => {
        if (!('fold' in r)) return [<Line key={i} line={r} />]
        if (open.has(i)) return r.fold.map((l, j) => <Line key={`${i}.${j}`} line={l} />)
        const n = r.fold.length
        const alike = r.fold.every((l) => l.mark === ' ')
        return [
          <button key={i} type="button" className="record-diff-fold" onClick={() => setOpen((o) => new Set(o).add(i))}>
            {alike ? `⋯ ${n} unchanged lines` : `Show ${n} more lines`}
          </button>,
        ]
      })}
    </>
  )
}

// A field a change changed: its name, what the change did to it, and its lines.
function FieldChanged({ f }: { f: FieldChange }) {
  const d = useMemo(() => fieldDiff(f.before, f.after), [f])
  const name = f.name || 'value'
  return (
    <section className={`record-diff-field${d.prose ? ' prose' : ''}`} aria-label={`${name}, ${d.what}`}>
      <header className="record-diff-head">
        <span className="record-diff-name">{name}</span>
        <span className={`record-diff-what ${d.tone}`}>{d.what}</span>
      </header>
      <Lines rows={d.rows} />
    </section>
  )
}

// The fields a change changed, each its lines before and after; a record's
// first change, its fields as they came.
function Changed({ c }: { c: RecordChange }) {
  if (c.changed.length === 0) return null
  if (c.from === null) return <Values fields={c.changed.map((f) => [f.name || 'value', f.after] as const)} boxed />
  return (
    <div className="record-diff">
      {c.changed.map((f) => (
        <FieldChanged key={f.name} f={f} />
      ))}
    </div>
  )
}

// Fields by name with their values, each cut to three lines.
function Values({ fields, boxed }: { fields: (readonly [string, unknown])[]; boxed?: boolean }) {
  return (
    <dl className={`record-history-values${boxed ? ' boxed' : ''}`}>
      {fields.map(([name, v]) => (
        <div key={name} className="record-history-field">
          <dt className="record-history-name">{name}</dt>
          <dd>
            {v === undefined || v === '' ? (
              <span className="record-history-none">{v === undefined ? 'none' : 'empty'}</span>
            ) : (
              <Clamped className="record-history-plain">{textOf(v)}</Clamped>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

// The record as a change left it, its state first, then its struct's
// fields in order and any others by name, in the box its entry opens.
function Then({ c, fields }: { c: RecordChange; fields: string[] }) {
  const content = c.content
  const rows: (readonly [string, unknown])[] = [['state', c.state || 'no state']]
  if (isFields(content)) {
    for (const f of fields) rows.push([f, content[f]])
    for (const f of Object.keys(content).sort()) if (!fields.includes(f)) rows.push([f, content[f]])
  } else {
    rows.push(['value', content])
  }
  return <Values fields={rows} />
}

// What a change did to the record's state: the state it moved from and
// the one it moved to, or the one it came out in and why there is no move.
function Moved({ c, latest }: { c: RecordChange; latest: boolean }) {
  const to = <span className={`record-state large${latest ? ' now' : ''}`}>{c.state || 'no state'}</span>
  const why = c.from === null ? (c.kind === 'found' ? 'history starts here' : 'added') : c.from === c.state ? 'state unchanged' : null
  if (why !== null)
    return (
      <>
        {to}
        <span className="record-history-moved">{why}</span>
      </>
    )
  return (
    <>
      <span className="record-state large was">
        <span className="visually-hidden">from </span>
        {c.from || 'no state'}
      </span>
      <svg className="record-history-arrow" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="visually-hidden">to</span>
      {to}
    </>
  )
}

const fieldsChanged = (n: number) => `${n} field${n === 1 ? '' : 's'} changed`

function Entry({ c, latest, fields, onNavigate }: { c: RecordChange; latest: boolean; fields: string[]; onNavigate: () => void }) {
  const [then, setThen] = useState(false)
  const first = c.from === null
  const dot = latest ? ' latest' : first ? ` ${c.kind}` : ''
  return (
    <li className="record-history-entry">
      <span className={`record-history-dot${dot}`} aria-hidden="true">
        {originIcon(c)}
      </span>
      <div className="record-history-body">
        <div className="record-history-head">
          <Moved c={c} latest={latest} />
          {!first && c.changed.length > 0 && <span className="record-history-count">· {fieldsChanged(c.changed.length)}</span>}
          <time dateTime={c.at}>{formatTime(c.at)}</time>
          {!first && (
            <button
              type="button"
              className="record-history-then"
              aria-expanded={then}
              aria-label="The record as this change left it"
              title={then ? 'Hide the record as this change left it' : 'The record as this change left it'}
              onClick={() => setThen((t) => !t)}
            >
              <TableIcon />
            </button>
          )}
        </div>
        <Origin c={c} onNavigate={onNavigate} />
        <Changed c={c} />
        {c.fired.length > 0 && (
          <ul className="record-history-fired" aria-label="Behaviours it fired">
            {c.fired.map((f) => (
              <li key={f.id}>
                ↪ {f.flowName || 'A flow you don’t see'}, a behaviour{f.byHand && ` run ${byHandPhrase(f.firedBy)}`}:{' '}
                <FiringLine f={f} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        )}
        {then && (
          <div className="record-history-snapshot">
            <span className="record-history-snapshot-title">The record as this change left it</span>
            <Then c={c} fields={fields} />
          </div>
        )}
      </div>
    </li>
  )
}

const changes = (n: number) => `${n} change${n === 1 ? '' : 's'}`

// How many changes the record had since it began, and how it began.
function since(h: RecordChanges): string {
  if (h.more) return `more than ${h.changes.length} changes`
  const oldest = h.changes[h.changes.length - 1]
  if (!oldest) return ''
  const n = h.changes.length - 1
  const at = formatTime(oldest.at)
  if (oldest.kind === 'found') return n > 0 ? `${changes(n)} since its history began on ${at}` : `its history began on ${at}`
  const how = oldest.run !== null ? 'a run added it' : 'it was added by hand'
  return n > 0 ? `${changes(n)} since ${how} on ${at}` : `${how.replace(/^it was /, '')} on ${at}`
}

// A record's history, as the History tab of its dialog shows it: the line
// saying where it stands, and the list under it, which alone scrolls.
// Asked for once it shows; state is the record's as the dialog has it,
// until the history says.
export function RecordHistory({
  struct,
  record,
  state,
  hidden,
  onNavigate,
}: {
  struct: number
  record: number
  state: string
  hidden?: boolean
  onNavigate: () => void
}) {
  const [history, setHistory] = useState<RecordChanges | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    getRecordChanges(struct, record)
      .then(setHistory)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }, [struct, record])
  useEffect(load, [load])

  // Only the changes that changed fields, when asked for; the latest is the
  // latest of all, whichever show.
  const [onlyFields, setOnlyFields] = useState(false)
  const all = history?.changes ?? []
  const editing = all.filter((c) => c.changed.length > 0)
  const filters = editing.length > 0 && editing.length < all.length
  const shown = filters && onlyFields ? editing : all
  const now = history?.record.state ?? state
  return (
    <>
      <div className="record-history-now" hidden={hidden}>
        <span>
          Now <span className="record-state large now">{now || 'no state'}</span>
          {history && history.changes.length > 0 && <> · {since(history)}</>}
        </span>
        {filters && (
          <div className="record-history-filter" role="group" aria-label="Which changes to show">
            <button type="button" aria-pressed={!onlyFields} onClick={() => setOnlyFields(false)}>
              All <span className="record-history-filter-count">{all.length}</span>
            </button>
            <button type="button" aria-pressed={onlyFields} onClick={() => setOnlyFields(true)}>
              Field changes <span className="record-history-filter-count">{editing.length}</span>
            </button>
          </div>
        )}
      </div>
      <div id="record-history" role="tabpanel" aria-label="History" className="record-history-scroll" hidden={hidden}>
        {error ? (
          <p className="record-history-status panel-warning">
            Couldn’t load its history: {error}{' '}
            <button type="button" className="link-button" onClick={load}>
              Try again
            </button>
          </p>
        ) : history === null ? (
          <p className="record-history-status">Loading the history…</p>
        ) : (
          <>
            <ol className="record-history">
              {shown.map((c) => (
                <Entry key={c.id} c={c} latest={c.id === all[0]?.id} fields={history.fields} onNavigate={onNavigate} />
              ))}
            </ol>
            {history.more && <p className="record-history-status">Only the latest {history.changes.length} changes are shown.</p>}
          </>
        )}
      </div>
    </>
  )
}
