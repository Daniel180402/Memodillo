import { ArrowDown, ArrowUp, Plus, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { BOARD_TEMPLATES, COLUMN_COLORS, boardProblem, colorOf, columnOfKind, freeName } from '@shared/boards'
import { TASK_STATUSES } from '@shared/tasks'
import type { Board, BoardColumn, ColumnColor, Task, TaskStatus } from '@shared/types'
import { errorText } from '../../format'
import { DOT } from './Board'
import { Chip, IconButton, Modal, cn } from './ui'

const withIds = (columns: Array<Omit<BoardColumn, 'id'>>): BoardColumn[] =>
  columns.map((column) => ({ ...column, id: crypto.randomUUID() }))

const START = [...BOARD_TEMPLATES, { name: '', columns: [{ name: '', kind: 'todo' as const }, { name: 'Fatto', kind: 'done' as const }] }]

/** Creates a board, or changes the name and the columns of one. */
export function BoardDialog({
  board,
  others,
  tasks,
  onSave,
  onDelete,
  onClose
}: {
  /** The board being edited; null for a new one. */
  board: Board | null
  /** The other boards of the project. */
  others: Board[]
  /** Those on this board, to ask where they go when their column is removed. */
  tasks: Task[]
  onSave: (board: Board, moves: Record<string, string>) => Promise<void>
  /** Missing when the board is the only one. */
  onDelete?: () => void
  onClose: () => void
}): React.JSX.Element {
  const [id] = useState(() => board?.id ?? crypto.randomUUID())
  const [template, setTemplate] = useState(board ? -1 : 0)
  const [name, setName] = useState(() => board?.name ?? freeName(START[0].name, others))
  const [columns, setColumns] = useState<BoardColumn[]>(() => board?.columns ?? withIds(START[0].columns))
  /** Removed columns that still hold tasks, and the column chosen for them. */
  const [removed, setRemoved] = useState<Array<{ column: BoardColumn; index: number; to: string | null }>>([])
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const draft: Board = { id, name, columns }
  const problem = boardProblem(draft, others)
  const held = (column: BoardColumn): number => tasks.filter((task) => task.columnId === column.id).length
  const destination = ({ column, to }: (typeof removed)[number]): string =>
    columns.find((candidate) => candidate.id === to)?.id ?? columnOfKind(draft, column.kind).id

  const change = (index: number, changes: Partial<BoardColumn>): void =>
    setColumns((previous) => previous.map((column, at) => (at === index ? { ...column, ...changes } : column)))
  const shift = (index: number, by: number): void =>
    setColumns((previous) => {
      const next = [...previous]
      const [column] = next.splice(index, 1)
      next.splice(index + by, 0, column)
      return next
    })
  const remove = (index: number): void => {
    const column = columns[index]
    if (held(column) > 0) setRemoved((previous) => [...previous, { column, index, to: null }])
    setColumns((previous) => previous.filter((_, at) => at !== index))
  }

  const save = async (): Promise<void> => {
    if (problem || saving) return
    setSaving(true)
    setFailure(null)
    try {
      await onSave(draft, Object.fromEntries(removed.map((item) => [item.column.id, destination(item)])))
    } catch (error) {
      setFailure(errorText(error))
      setSaving(false)
    }
  }

  return (
    <Modal title={board ? 'Modifica board' : 'Nuova board'} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        {!board && (
          <div className="field mb-4">
            <span className="text-muted">Parti da</span>
            <div className="flex flex-wrap gap-1.5">
              {START.map((item, index) => (
                <Chip
                  key={item.name}
                  active={index === template}
                  onClick={() => {
                    setTemplate(index)
                    setName(item.name && freeName(item.name, others))
                    setColumns(withIds(item.columns))
                  }}
                >
                  {item.name || 'Da zero'}
                </Chip>
              ))}
            </div>
          </div>
        )}
        <label className="field">
          <span>Nome</span>
          <input
            type="text"
            value={name}
            maxLength={60}
            placeholder="Es. Candidature"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <div className="field">
          <span className="text-muted">Colonne</span>
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {columns.map((column, index) => {
              const label = column.name.trim() || `colonna ${index + 1}`
              return (
                <li key={column.id} className="flex items-center gap-1.5">
                  <ColorPicker
                    label={`Colore di ${label}`}
                    value={colorOf(column)}
                    onChange={(color) => change(index, { color })}
                  />
                  <input
                    type="text"
                    className="min-w-0 flex-1"
                    aria-label={`Nome della colonna ${index + 1}`}
                    value={column.name}
                    maxLength={40}
                    placeholder="Nome della colonna"
                    onChange={(event) => change(index, { name: event.target.value })}
                  />
                  <select
                    className="w-32 shrink-0"
                    aria-label={`Tipo di ${label}`}
                    value={column.kind}
                    onChange={(event) => change(index, { kind: event.target.value as TaskStatus })}
                  >
                    {TASK_STATUSES.map((status) => (
                      <option key={status.id} value={status.id}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                  <IconButton
                    label={`Sposta prima ${label}`}
                    disabled={index === 0}
                    onClick={() => shift(index, -1)}
                  >
                    <ArrowUp size={15} />
                  </IconButton>
                  <IconButton
                    label={`Sposta dopo ${label}`}
                    disabled={index === columns.length - 1}
                    onClick={() => shift(index, 1)}
                  >
                    <ArrowDown size={15} />
                  </IconButton>
                  <IconButton
                    label={`Elimina ${label}`}
                    disabled={columns.length <= 2}
                    onClick={() => remove(index)}
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </li>
              )
            })}
          </ol>
          <button
            type="button"
            className="btn btn--ghost mt-2 inline-flex items-center gap-1.5"
            onClick={() => setColumns((previous) => [...previous, ...withIds([{ name: '', kind: 'doing' }])])}
          >
            <Plus size={15} /> Aggiungi colonna
          </button>
          <p className="m-0 mt-1 text-[12.5px] text-faint">
            Il nome è libero. Il tipo dice come trattare i task: quali contare come aperti e dopo quanto segnalarli fermi.
          </p>
        </div>

        {removed.map((item) => {
          const count = held(item.column)
          return (
            <div key={item.column.id} className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2">
              <span className="min-w-0 flex-1 text-[13px]">
                “{item.column.name}” ha {count} task: {count === 1 ? 'spostalo' : 'spostali'} in
              </span>
              <select
                className="w-40 shrink-0"
                aria-label={`Dove spostare i task di ${item.column.name}`}
                value={destination(item)}
                onChange={(event) =>
                  setRemoved((previous) =>
                    previous.map((other) => (other === item ? { ...other, to: event.target.value } : other))
                  )
                }
              >
                {columns.map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.name || 'Senza nome'}
                  </option>
                ))}
              </select>
              <IconButton
                label={`Tieni ${item.column.name}`}
                onClick={() => {
                  setRemoved((previous) => previous.filter((other) => other !== item))
                  setColumns((previous) => [...previous.slice(0, item.index), item.column, ...previous.slice(item.index)])
                }}
              >
                <Undo2 size={15} />
              </IconButton>
            </div>
          )
        })}

        <div className="row row--wrap" style={{ marginTop: 18 }}>
          <button type="submit" className="btn btn--primary" disabled={problem !== null || saving}>
            {saving ? 'Salvataggio…' : board ? 'Salva' : 'Crea board'}
          </button>
          <span role="status" className={cn('text-[12.5px]', failure ? 'text-danger' : 'text-muted')}>
            {failure ?? problem}
          </span>
          <span className="spacer" />
          {onDelete && (
            <button type="button" className="btn btn--danger inline-flex items-center gap-2" onClick={onDelete}>
              <Trash2 size={14} /> Elimina board
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}

/** The system's own menu, behind a coloured dot. */
function ColorPicker({
  label,
  value,
  onChange
}: {
  label: string
  value: ColumnColor
  onChange: (color: ColumnColor) => void
}): React.JSX.Element {
  return (
    <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-field has-focus-visible:outline-2 has-focus-visible:outline-accent">
      <span className={cn('size-3 rounded-full', DOT[value])} />
      <select
        aria-label={label}
        title={label}
        value={value}
        className="absolute inset-0 size-full cursor-pointer p-0 opacity-0"
        onChange={(event) => onChange(event.target.value as ColumnColor)}
      >
        {COLUMN_COLORS.map((color) => (
          <option key={color.id} value={color.id}>
            {color.label}
          </option>
        ))}
      </select>
    </span>
  )
}
