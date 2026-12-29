/** Every text the source passes to `t`, `msg` or `translate`, read from the syntax tree. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

export function textsIn(root) {
  const found = new Map()
  for (const entry of readdirSync(root, { recursive: true }).map(String)) {
    if (!/\.tsx?$/.test(entry) || /i18n\.ts$|locales/.test(entry)) continue
    const path = join(root, entry)
    const kind = entry.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, kind)
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText()
        const text = name === 't' || name === 'msg' ? node.arguments[0] : name === 'translate' ? node.arguments[1] : null
        if (text && ts.isStringLiteralLike(text) && !found.has(text.text)) {
          found.set(text.text, `${entry}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return found
}
