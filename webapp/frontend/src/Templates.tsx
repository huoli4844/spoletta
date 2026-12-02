import { useEffect, useRef, useState, type ReactNode } from 'react'
import { uiText } from './i18n.ts'
import { listTemplates, type FlowTemplate, type ProcessKind, type TemplateNeed } from './api'
import { AgentIcon, ConnectorIcon, FlowIcon, HumanIcon, ScriptIcon, SubflowIcon } from './icons'
import { pageHash } from './address'

// Ready flows to start from, kept in the webapp (templates.go): each says
// what it does, its steps, and what it needs of the app, a repository, a
// connector or a role, and whether the app has it. Using one makes it a
// new flow, which opens; what it still lacks shows on its board as its
// problems. On an empty list of flows it shows in place; otherwise New
// from template opens it as a dialog.
export function TemplateGallery({
  admin,
  signIn,
  onUse,
  onError,
}: {
  // Whether whoever looks may install connectors and give roles, and
  // whether people sign in, without which anyone decides reviews.
  admin: boolean
  signIn: boolean
  onUse: (t: FlowTemplate) => Promise<void>
  onError: (err: unknown) => void
}) {
  const [templates, setTemplates] = useState<FlowTemplate[] | null>(null)
  const [using, setUsing] = useState<string | null>(null)
  useEffect(() => {
    listTemplates().then(setTemplates, onError)
  }, [onError])

  const use = async (t: FlowTemplate) => {
    setUsing(t.id)
    try {
      await onUse(t)
    } catch (err) {
      onError(err)
      setUsing(null)
    }
  }

  if (!templates) return <p className="flows-note">{uiText('Loading the templates…')}</p>
  return (
    <ul className="template-list">
      {templates.map((t) => (
        <li key={t.id} className="template-card">
          <h3>{uiText(t.title)}</h3>
          <p className="template-description">{uiText(t.description)}</p>
          <ol className="template-steps" aria-label={uiText('Its processes')}>
            {t.steps.map((s) => (
              <li key={s.name} title={KIND_LABELS[s.kind]}>
                {KIND_ICONS[s.kind]}
                {uiText(s.name)}
              </li>
            ))}
          </ol>
          {t.needs.length > 0 && (
            <ul className="template-needs" aria-label={uiText('What it needs')}>
              {t.needs.map((n) => (
                <li key={`${n.kind}:${n.name}`} className={n.met ? 'met' : 'unmet'}>
                  <Need need={n} admin={admin} signIn={signIn} />
                </li>
              ))}
            </ul>
          )}
          <button className="template-use" disabled={using !== null} onClick={() => void use(t)}>
            {using === t.id ? uiText('Making it…') : uiText('Use this template')}
          </button>
        </li>
      ))}
    </ul>
  )
}

// What a template needs, and what to do while the app hasn't it.
function Need({ need, admin, signIn }: { need: TemplateNeed; admin: boolean; signIn: boolean }) {
  const settings = (path: string, what: string) =>
    admin && <a href={pageHash(`#/settings/${path}`)}>{uiText('Settings → {1}', [what])}</a>

  switch (need.kind) {
    case 'repository':
      return uiText('After creating the flow, add a repository named {1} in its settings.', [need.name])
    case 'connector':
      return need.met ? (
        uiText('The {1} connector is installed.', [need.title])
      ) : (
        <>
          {uiText('An admin must install the {1} connector before this flow can run.', [need.title])}{' '}
          {settings('connectors', uiText('Connectors'))}
        </>
      )
    case 'role':
      if (!signIn) return uiText('This flow needs a reviewer. With sign-in enabled, only people with the {1} role can review.', [need.name])
      return need.met ? (
        uiText('People with the {1} role decide reviews.', [need.name])
      ) : (
        <>
          {uiText('Nobody has the {1} role yet, so only admins can decide reviews.', [need.name])}{' '}
          {settings('people', uiText('People'))}
        </>
      )
  }
}

// The gallery as a dialog, from New from template.
export function TemplateDialog({
  admin,
  signIn,
  onUse,
  onClose,
  onError,
}: {
  admin: boolean
  signIn: boolean
  onUse: (t: FlowTemplate) => Promise<void>
  onClose: () => void
  onError: (err: unknown) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="review-dialog template-dialog" aria-label={uiText('New from a template')} onClose={onClose}>
      <header className="panel-header">
        <h2>{uiText('New from a template')}</h2>
        <button className="panel-close" onClick={onClose} aria-label={uiText('Close')}>
          ×
        </button>
      </header>
      <p className="panel-note">{uiText('A ready flow to start from, made a flow of your own to change as you like.')}</p>
      <TemplateGallery admin={admin} signIn={signIn} onUse={onUse} onError={onError} />
    </dialog>
  )
}

const KIND_LABELS: Record<ProcessKind, string> = {
  agent: uiText('An agent'),
  script: uiText('A script'),
  human: uiText('A person'),
  flow: uiText('A flow of its own'),
  subflow: uiText('Another flow'),
  connector: uiText('A connector'),
}

const KIND_ICONS: Record<ProcessKind, ReactNode> = {
  agent: <AgentIcon />,
  script: <ScriptIcon />,
  human: <HumanIcon />,
  flow: <FlowIcon />,
  subflow: <SubflowIcon />,
  connector: <ConnectorIcon />,
}
