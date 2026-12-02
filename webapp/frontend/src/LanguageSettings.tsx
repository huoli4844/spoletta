// The browser's language preference applies across projects and reloads
// the current page so every label uses the selected language.
import { useState, type FormEvent } from 'react'
import { languagePreference, setLanguage, uiText, type LanguagePreference } from './i18n.ts'

export default function LanguageSettings({ onError }: { onError: (error: unknown) => void }) {
  const [choice, setChoice] = useState(languagePreference)
  const save = (event: FormEvent) => {
    event.preventDefault()
    try {
      setLanguage(choice)
    } catch {
      onError(uiText('The browser could not save the language preference.'))
    }
  }
  return (
    <section className="flow-section">
      <h2>{uiText('Language')}</h2>
      <p className="flows-note">{uiText('Choose the interface language for this browser. Saving reloads this page.')}</p>
      <form onSubmit={save}>
        <label>
          {uiText('Interface language')}{' '}
          <select value={choice} onChange={(event) => setChoice(event.target.value as LanguagePreference)}>
            <option value="auto">{uiText('Browser default')}</option>
            <option value="en" lang="en">English</option>
            <option value="zh-CN" lang="zh-CN">简体中文</option>
          </select>
        </label>{' '}
        <button type="submit" disabled={choice === languagePreference}>{uiText('Save')}</button>
      </form>
    </section>
  )
}
