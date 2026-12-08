import { useEffect, useState } from 'react'
import { listExperimentalFeatures, setExperimentalFeature, type ExperimentalFeature } from './api'
import { reloadMe } from './Account'
import { formatTime } from './Runs'
import { SettingsEmpty, SettingsHead } from './SettingsHead'

// The settings' Experimental tab, in the Instance group: the features still
// being tried out, each with what it does and a switch the instance's
// admins turn it on or off with, for everyone in every project, and who
// turned it on and when. A feature turned on or off is asked of /api/me
// again (reloadMe), so pages offer it, or stop offering it, without being
// loaded again; see experimental in Account.tsx.
export function ExperimentalSection({ onError }: { onError: (err: unknown) => void }) {
  const [features, setFeatures] = useState<ExperimentalFeature[] | null>(null)
  // The features being turned on or off, by id, whose switches wait for
  // the server's answer.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    listExperimentalFeatures().then(setFeatures, onError)
  }, [onError])

  const toggle = async (f: ExperimentalFeature, enabled: boolean) => {
    setSaving((s) => new Set(s).add(f.id))
    try {
      const now = await setExperimentalFeature(f.id, enabled)
      setFeatures((fs) => fs && fs.map((x) => (x.id === now.id ? now : x)))
      reloadMe().catch(() => {})
    } catch (err) {
      onError(err)
    } finally {
      setSaving((s) => {
        const left = new Set(s)
        left.delete(f.id)
        return left
      })
    }
  }

  return (
    <section className="flow-section experimental" aria-label="Experimental">
      <SettingsHead
        title="Experimental"
        lead="Features still being tried out, each turned on here for everyone in every project."
        more="They may change, or go away, in a later version of Spoletta; turning one off takes it away again from every page. They change what pages offer, never what runs do: a run goes the same whether a feature is on or off."
      />
      {features === null ? (
        <p className="flows-note">Loading…</p>
      ) : features.length === 0 ? (
        <SettingsEmpty>No features are being tried out in this version of Spoletta.</SettingsEmpty>
      ) : (
        <ul className="flow-list experimental-list">
          {features.map((f) => (
            <li key={f.id}>
              <div className="experimental-item">
                <span className="experimental-what">
                  <span className="flow-card-name">{f.name}</span>
                  <span className="flows-note">{f.description}</span>
                  <span className={f.enabled ? 'experimental-state on' : 'experimental-state'}>{stateOf(f)}</span>
                </span>
                <label className="schedule-toggle" title={f.enabled ? `Turn ${f.name} off` : `Turn ${f.name} on`}>
                  <input
                    type="checkbox"
                    checked={f.enabled}
                    disabled={saving.has(f.id)}
                    onChange={(e) => toggle(f, e.target.checked)}
                    aria-label={`${f.name} on for everyone`}
                  />
                  <span aria-hidden />
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Whether a feature is on, and if so who turned it on and when, as far as
// the instance knows: nobody is named when nobody signs in.
function stateOf(f: ExperimentalFeature): string {
  if (!f.enabled) return 'Off'
  const at = f.enabledAt ? formatTime(f.enabledAt) : ''
  if (f.enabledBy) return `On for everyone, turned on by ${f.enabledBy}${at ? ` on ${at}` : ''}`
  return at ? `On for everyone since ${at}` : 'On for everyone'
}
