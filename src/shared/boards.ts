/**
 * Boards and their columns. Every column has a kind, one of the four states a
 * task can be in: names are free, while counts and reminders follow the kind.
 *
 * Tasks name their board and column in words, so the files read well on their
 * own; a name that was changed or typed by hand is resolved here.
 */
import { TASK_STATUSES } from './tasks'
import { getLanguage, msg, t, translate } from './i18n'
import type { Board, BoardColumn, ColumnColor, TaskStatus } from './types'

export const COLUMN_COLORS: Array<{ id: ColumnColor; label: string }> = [
  { id: 'orange', label: msg('Arancione') },
  { id: 'yellow', label: msg('Giallo') },
  { id: 'green', label: msg('Verde') },
  { id: 'blue', label: msg('Blu') },
  { id: 'violet', label: msg('Viola') },
  { id: 'red', label: msg('Rosso') },
  { id: 'grey', label: msg('Grigio') }
]

const KIND_COLOR: Record<TaskStatus, ColumnColor> = { todo: 'orange', doing: 'yellow', waiting: 'grey', done: 'green' }

export const colorOf = (column: BoardColumn): ColumnColor => column.color ?? KIND_COLOR[column.kind]

/** What a project starts with, and all that unfiled tasks have. */
export const DEFAULT_BOARD: Board = {
  id: 'default',
  name: 'Board',
  columns: TASK_STATUSES.map(({ id, label }) => ({ id, name: label, kind: id }))
}

export const BOARD_TEMPLATES: Array<{ name: string; columns: Array<Omit<BoardColumn, 'id'>> }> = [
  { name: msg('Lavoro'), columns: TASK_STATUSES.map(({ id, label }) => ({ name: label, kind: id })) },
  {
    name: msg('Candidature'),
    columns: [
      { name: msg('Da inviare'), kind: 'todo' },
      { name: msg('Inviata'), kind: 'waiting' },
      { name: msg('Colloquio'), kind: 'doing' },
      { name: msg('Offerta'), kind: 'doing', color: 'blue' },
      { name: msg('Chiusa'), kind: 'done' }
    ]
  },
  {
    name: msg('Contenuti'),
    columns: [
      { name: msg('Idea'), kind: 'todo' },
      { name: msg('Bozza'), kind: 'doing' },
      { name: msg('Revisione'), kind: 'waiting' },
      { name: msg('Pubblicato'), kind: 'done' }
    ]
  },
  {
    name: msg('Semplice'),
    columns: [
      { name: msg('Da fare'), kind: 'todo' },
      { name: msg('Fatto'), kind: 'done' }
    ]
  }
]

export interface Place {
  board: Board
  column: BoardColumn
}

export const sameLabel = (a: string, b: string): boolean =>
  a.trim().normalize('NFC').toLowerCase() === b.trim().normalize('NFC').toLowerCase()

/**
 * The usual columns keep their Italian names in the files, whatever the
 * language of the interface: changing it must not rewrite anyone's tasks.
 */
export const columnLabel = (name: string): string =>
  TASK_STATUSES.some(({ label }) => label === name) ? t(name) : name

/** The way back: what a column typed in the interface is called in the files. */
export function storedColumnName(name: string): string {
  if (getLanguage() === 'it') return name
  return TASK_STATUSES.find(({ label }) => sameLabel(t(label), name))?.label ?? name
}

/** By the name it has now, then by one it had before. */
function named<T extends { name: string; was?: string[] }>(items: T[], name: string): T | undefined {
  if (!name.trim()) return undefined
  return (
    items.find((item) => sameLabel(item.name, name)) ??
    items.find((item) => item.was?.some((old) => sameLabel(old, name)))
  )
}

/** Where to look when a board has no column of a kind. */
const NEAREST: Record<TaskStatus, TaskStatus[]> = {
  todo: ['todo', 'doing', 'waiting'],
  doing: ['doing', 'todo', 'waiting'],
  waiting: ['waiting', 'doing', 'todo'],
  done: ['done']
}

export function columnOfKind(board: Board, kind: TaskStatus): BoardColumn {
  for (const wanted of NEAREST[kind]) {
    const found = board.columns.find((column) => column.kind === wanted)
    if (found) return found
  }
  return board.columns[0]
}

/** The place a task's header names, or the closest one. */
export function locate(boards: Board[], stored: { board: string; column: string; closed: boolean }): Place {
  const board = named(boards, stored.board) ?? boards[0]
  const known = TASK_STATUSES.find(
    ({ id, label }) =>
      sameLabel(label, stored.column) || sameLabel(translate('en', label), stored.column) || id === stored.column.trim()
  )
  const column =
    named(board.columns, stored.column) ?? columnOfKind(board, known?.id ?? (stored.closed ? 'done' : 'todo'))
  return { board, column }
}

/** The place on other boards that best matches the one a task is leaving. */
export function equivalent(boards: Board[], from: Place): Place {
  const board = named(boards, from.board.name) ?? boards[0]
  const twin = named(board.columns, from.column.name)
  return { board, column: twin?.kind === from.column.kind ? twin : columnOfKind(board, from.column.kind) }
}

/** Finds a place by ids; undefined when either is gone. */
export function placeById(boards: Board[], boardId: string, columnId: string): Place | undefined {
  const board = boards.find((candidate) => candidate.id === boardId)
  const column = board?.columns.find((candidate) => candidate.id === columnId)
  return board && column && { board, column }
}

/** Why a board cannot be saved, in words for the user; null when it can. */
export function boardProblem(board: Board, others: Board[]): string | null {
  if (!board.name.trim()) return t('Dai un nome alla board.')
  if (others.some((other) => sameLabel(other.name, board.name))) return t('C’è già una board con questo nome.')
  if (board.columns.some((column) => !column.name.trim())) return t('Dai un nome a ogni colonna.')
  const twin = board.columns.find((column, index) =>
    board.columns.slice(0, index).some((other) => sameLabel(other.name, column.name))
  )
  if (twin) return t('Due colonne si chiamano “{name}”.', { name: columnLabel(twin.name.trim()) })
  if (!board.columns.some((column) => column.kind !== 'done')) return t('Serve almeno una colonna per i task aperti.')
  if (!board.columns.some((column) => column.kind === 'done')) return t('Serve almeno una colonna di tipo “Fatto”.')
  return null
}

/** Reads boards from a file anyone can edit, mending what would not work. */
export function boardsFrom(value: unknown): Board[] {
  const boards: Board[] = []
  for (const raw of Array.isArray(value) ? value : []) {
    const entry = (raw ?? {}) as Partial<Board>
    const columns: BoardColumn[] = []
    for (const item of Array.isArray(entry.columns) ? entry.columns : []) {
      const column = (item ?? {}) as Partial<BoardColumn>
      const name = typeof column.name === 'string' ? column.name.trim() : ''
      if (!name) continue
      const color = COLUMN_COLORS.find(({ id }) => id === column.color)?.id
      columns.push({
        id: freeId(column.id, name, columns),
        name: freeName(name, columns),
        kind: TASK_STATUSES.find(({ id }) => id === column.kind)?.id ?? 'todo',
        ...(color && { color }),
        ...names(column.was)
      })
    }
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    if (!name || columns.length === 0) continue
    const add = (kind: TaskStatus, position: number): void => {
      const label = TASK_STATUSES.find(({ id }) => id === kind)?.label ?? kind
      columns.splice(position, 0, { id: freeId(kind, kind, columns), name: freeName(label, columns), kind })
    }
    if (!columns.some((column) => column.kind !== 'done')) add('todo', 0)
    if (!columns.some((column) => column.kind === 'done')) add('done', columns.length)
    boards.push({ id: freeId(entry.id, name, boards), name: freeName(name, boards), columns, ...names(entry.was) })
  }
  return boards.length > 0 ? boards : [DEFAULT_BOARD]
}

const names = (value: unknown): { was?: string[] } => {
  const was = (Array.isArray(value) ? value : []).filter((name): name is string => typeof name === 'string')
  return was.length > 0 ? { was } : {}
}

function freeId(id: unknown, fallback: string, taken: Array<{ id: string }>): string {
  const base = typeof id === 'string' && id ? id : fallback
  let free = base
  for (let n = 2; taken.some((other) => other.id === free); n += 1) free = `${base}-${n}`
  return free
}

export function freeName(name: string, taken: Array<{ name: string }>): string {
  let free = name
  for (let n = 2; taken.some((other) => sameLabel(other.name, free)); n += 1) free = `${name} (${n})`
  return free
}
