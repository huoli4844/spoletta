// The interface language is chosen once on load, so labels defined in
// modules and labels rendered by React always use the same language.
import { zhCN } from './zh-CN.ts'

export type Language = 'en' | 'zh-CN'
export type LanguagePreference = Language | 'auto'

const LANGUAGE_KEY = 'spoletta-language'

export function interfaceLanguage(preference: LanguagePreference, browserLanguage: string): Language {
  if (preference !== 'auto') return preference
  return /^zh(?:-|$)/i.test(browserLanguage) ? 'zh-CN' : 'en'
}

function readLanguage(): LanguagePreference {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY)
    if (saved === 'zh-CN' || saved === 'en') return saved
  } catch {
    // The browser language still works when storage is off.
  }
  return 'auto'
}

export const languagePreference = readLanguage()
export const locale = interfaceLanguage(languagePreference, typeof navigator === 'undefined' ? '' : navigator.language)

export function setLanguage(preference: LanguagePreference) {
  if (preference === 'auto') localStorage.removeItem(LANGUAGE_KEY)
  else localStorage.setItem(LANGUAGE_KEY, preference)
  window.location.reload()
}

// English source messages double as fallbacks. Numbered placeholders let
// translations move names, counts and dates without changing the values.
export function uiText(message: string, values: readonly unknown[] = []): string {
  const translated = locale === 'zh-CN' && Object.hasOwn(zhCN, message) ? zhCN[message] : message
  if (!values.length) return translated
  return translated.replace(/\{([1-9]\d*)\}/g, (whole, number) => {
    const i = Number(number) - 1
    return i < values.length ? String(values[i]) : whole
  })
}
