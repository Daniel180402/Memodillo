/**
 * The language of the interface. Texts are written in Italian where they are
 * used and double as the keys of the other languages, so the code stays
 * readable and a missing translation still shows something sensible.
 *
 * Each process keeps its own current language, set from the settings.
 */
import { en } from './locales/en'

export type Language = 'en' | 'it'

export const INTERFACE_LANGUAGES: Array<{ id: Language; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'it', label: 'Italiano' }
]

type Values = Record<string, string | number | null | undefined>

let current: Language = 'en'

export const setLanguage = (language: Language): void => {
  current = language
}

export const getLanguage = (): Language => current

/** For dates; the region is the user's when it goes with the language. */
export function locale(): string {
  if (current === 'it') return 'it-IT'
  const own = Intl.DateTimeFormat().resolvedOptions().locale
  return own.startsWith('en') ? own : 'en-GB'
}

/**
 * A text in the given language. `{name}` is filled in from `values`. Whatever
 * follows a `|` in the key only tells apart two uses of the same word.
 */
export function translate(language: Language, key: string, values: Values = {}): string {
  const text = (language === 'en' ? en[key] : undefined) ?? key.replace(/\|[^|]*$/, '')
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole))
}

export const t = (key: string, values?: Values): string => translate(current, key, values)

/** Marks a text kept in a constant, to be passed to `t` where it is shown. */
export const msg = (key: string): string => key
