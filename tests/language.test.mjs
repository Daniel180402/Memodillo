import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, section, takeFailures } from './harness.mjs'
import { textsIn } from './texts.mjs'
import { boardRules, en, i18n, taskRules, templates } from './.build/modules.mjs'

const { setLanguage, t } = i18n
const holes = (text) => [...text.matchAll(/\{\w+\}/g)].map(([hole]) => hole).sort().join()

export async function run() {
  const texts = textsIn(join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src'))

  section('Translations')
  const missing = [...texts].filter(([text]) => !(text in en))
  check('every text has its English', missing.length === 0, missing.map(([text, where]) => `${where} ${text}`).join('; '))
  const unused = Object.keys(en).filter((text) => !texts.has(text))
  check('no translation is left over', unused.length === 0, unused.join('; '))
  const uneven = Object.entries(en).filter(([text, english]) => holes(text) !== holes(english))
  check('both languages fill in the same values', uneven.length === 0, uneven.map(([text]) => text).join('; '))

  setLanguage('en')
  check('values are filled in', t('Torna a {to}', { to: 'Trasloco' }) === 'Back to Trasloco')
  check('a value is never read as a hole', t('Torna a {to}', { to: '{to}' }) === 'Back to {to}')
  check('an unknown text is shown as it is', t('Mai scritto') === 'Mai scritto')
  setLanguage('it')
  check('Italian drops the note after the bar', t('Attiva|stato') === 'Attiva')

  section('Columns in another language')
  setLanguage('en')
  const { DEFAULT_BOARD, boardProblem, columnLabel, locate, storedColumnName } = boardRules
  check('the usual names are translated', columnLabel('Da fare') === 'To do')
  check('those of the user are not', columnLabel('Colloquio') === 'Colloquio')
  check('a usual name is stored as always', storedColumnName('to do') === 'Da fare' && storedColumnName('Sent') === 'Sent')
  const typed = locate([DEFAULT_BOARD], { board: '', column: 'Waiting', closed: false })
  check('an English state typed in a file is understood', typed.column.id === 'waiting')
  const twice = { ...DEFAULT_BOARD, columns: [...DEFAULT_BOARD.columns, { id: 'x', name: 'Da fare', kind: 'todo' }] }
  check('a repeated name is told as it reads', boardProblem(twice, []) === 'Two columns are called “To do”.')
  setLanguage('it')
  check('in Italian nothing is renamed', columnLabel('Da fare') === 'Da fare' && storedColumnName('To do') === 'To do')

  section('Reminder in English')
  setLanguage('en')
  const reminder = (title, people = ['Paolo']) => taskRules.reminderText({ title, people })
  check('about a topic', reminder('Reply from Paolo about the deploy') === "Hi Paolo, I'm writing about the deploy: any news?")
  check('about a title', reminder('Budget') === "Hi Paolo, I'm writing about “Budget”: any news?")
  check('without a name', reminder('Budget', []) === "Hi, I'm writing about “Budget”: any news?")
  check('an empty title does no harm', reminder('').startsWith('Hi Paolo'))

  section('What the model reads')
  const outline = templates.renderOutline(templates.templateById('riunione'))
  check('the outline does not follow the interface', outline.startsWith('## Sintesi\n'))
  setLanguage('it')
  return takeFailures()
}
