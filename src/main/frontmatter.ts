/** Markdown files with a YAML header, the format Obsidian calls properties. */
import { parse, stringify } from 'yaml'

export type Properties = Record<string, unknown>

const HEADER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/

export function parseDocument(text: string): { properties: Properties; body: string } {
  const match = HEADER.exec(text)
  if (!match) return { properties: {}, body: text }
  try {
    const parsed: unknown = parse(match[1])
    if (parsed === null) return { properties: {}, body: text.slice(match[0].length) }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) return { properties: {}, body: text }
    return { properties: parsed as Properties, body: text.slice(match[0].length) }
  } catch {
    // Not a header we can read: keep every character as text rather than lose it.
    return { properties: {}, body: text }
  }
}

export function formatDocument(properties: Properties, body: string): string {
  const kept = Object.fromEntries(
    Object.entries(properties).filter(
      ([, value]) =>
        value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)
    )
  )
  return `---\n${stringify(kept, { lineWidth: 0 })}---\n${body}`
}
