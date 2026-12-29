import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  keymap,
  placeholder,
  type Command,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { minimalSetup } from 'codemirror'
import { t } from '@shared/i18n'
import { useEffect, useRef } from 'react'

const style = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.55em', fontWeight: '680', lineHeight: '1.4' },
  { tag: tags.heading2, fontSize: '1.28em', fontWeight: '660' },
  { tag: tags.heading3, fontSize: '1.12em', fontWeight: '650' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '650' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--text-muted)' },
  { tag: tags.monospace, fontFamily: 'var(--mono)', fontSize: '0.92em', color: 'var(--accent)' },
  { tag: tags.quote, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: [tags.link, tags.url], color: 'var(--accent)' },
  { tag: tags.processingInstruction, color: 'var(--text-faint)' }
])

const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--text)', fontSize: '15px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.7' },
  '.cm-content': { padding: '4px 0 40vh', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-placeholder': { color: 'var(--text-faint)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    background: 'var(--accent-soft)'
  },
  '.cm-marked': { backgroundColor: 'var(--warning-soft)', borderRadius: '3px' },
  '.cm-checkbox': { fontFamily: 'var(--mono)', color: 'var(--accent)', cursor: 'pointer' }
})

/** Decorates every match in view, as Piece of Paper did for ==text== and [ ]. */
function decorate(regexp: RegExp, className: string): ViewPlugin<{ decorations: DecorationSet }> {
  const matcher = new MatchDecorator({ regexp, decoration: Decoration.mark({ class: className }) })
  return ViewPlugin.define(
    (view) => ({
      decorations: matcher.createDeco(view),
      update(update: ViewUpdate) {
        this.decorations = matcher.updateDeco(update, this.decorations)
      }
    }),
    { decorations: (plugin) => plugin.decorations }
  )
}

/** Clicking [ ] ticks it, clicking [x] clears it. */
const checkboxes = EditorView.domEventHandlers({
  mousedown(event, view) {
    const target = event.target as HTMLElement
    if (!target.closest('.cm-checkbox')) return false
    const position = view.posAtDOM(target.closest('.cm-checkbox') as HTMLElement)
    const text = view.state.sliceDoc(position, position + 3)
    if (!/^\[[ xX]\]$/.test(text)) return false
    event.preventDefault()
    view.dispatch({ changes: { from: position + 1, to: position + 2, insert: text[1] === ' ' ? 'x' : ' ' } })
    return true
  }
})

/** Wraps the selection in a mark, or takes the mark away when it is there. */
function toggle(mark: string): Command {
  return (view) => {
    const size = mark.length
    view.dispatch(
      view.state.changeByRange((range) => {
        const wrapped =
          view.state.sliceDoc(range.from - size, range.from) === mark &&
          view.state.sliceDoc(range.to, range.to + size) === mark
        return wrapped
          ? {
              changes: [
                { from: range.from - size, to: range.from },
                { from: range.to, to: range.to + size }
              ],
              range: EditorSelection.range(range.from - size, range.to - size)
            }
          : {
              changes: [
                { from: range.from, insert: mark },
                { from: range.to, insert: mark }
              ],
              range: EditorSelection.range(range.from + size, range.to + size)
            }
      })
    )
    return true
  }
}

export function MarkdownEditor({
  value,
  onChange
}: {
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    if (!host.current) return undefined
    const view = new EditorView({
      doc: value,
      parent: host.current,
      extensions: [
        keymap.of([
          { key: 'Mod-b', run: toggle('**') },
          { key: 'Mod-i', run: toggle('*') },
          { key: 'Mod-Shift-h', run: toggle('==') }
        ]),
        minimalSetup,
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(style),
        decorate(/==[^=\n]+==/g, 'cm-marked'),
        decorate(/(?<=^\s*(?:[-*+]|\d+[.)])\s)\[[ xX]\]/g, 'cm-checkbox'),
        checkboxes,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ spellcheck: 'true', 'aria-label': t('Testo della pagina') }),
        placeholder(t('Scrivi in Markdown…')),
        theme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) change.current(update.state.doc.toString())
        })
      ]
    })
    editor.current = view
    return () => view.destroy()
    // The editor owns its text once created; later values arrive below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The file changed outside the app: show what is on disk now.
  useEffect(() => {
    const view = editor.current
    if (view && view.state.doc.toString() !== value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
    }
  }, [value])

  return <div ref={host} />
}
