import { Plus, SquareKanban, X } from 'lucide-react'
import { useState } from 'react'
import type { Task } from '@shared/types'
import { columnLabel } from '@shared/boards'
import { t } from '@shared/i18n'
import { Chip } from './ui'

/** Ties a recording or a page to tasks of the board, existing or new. */
export function TaskLinker({
  tasks,
  linked,
  pending = [],
  projectId,
  onLink,
  onUnlink,
  onCreate,
  onDropPending,
  onOpen
}: {
  tasks: Task[]
  linked: string[]
  /** Titles of tasks that will be created on save. */
  pending?: string[]
  projectId: string | null
  onLink: (id: string) => void
  onUnlink: (id: string) => void
  onCreate: (title: string) => void
  onDropPending?: (title: string) => void
  onOpen?: (task: Task) => void
}): React.JSX.Element {
  const [title, setTitle] = useState('')
  const open = tasks.filter((task) => task.status !== 'done' && !linked.includes(task.id))
  const here = open.filter((task) => task.projectId === projectId)
  const elsewhere = open.filter((task) => task.projectId !== projectId)

  const create = (): void => {
    if (!title.trim()) return
    onCreate(title.trim())
    setTitle('')
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2 empty:hidden">
        {linked.map((id) => {
          const task = tasks.find((candidate) => candidate.id === id)
          if (!task) return null
          return (
            <span key={id} className="inline-flex items-center">
              <Chip active onClick={() => (onOpen ? onOpen(task) : onUnlink(id))} title={onOpen ? t('Apri il task') : t('Scollega')}>
                <SquareKanban size={13} className="shrink-0" />
                <span className="truncate">{task.title}</span>
                <span className="shrink-0 text-faint">
                  {columnLabel(task.columnName)}
                </span>
              </Chip>
              <button
                type="button"
                aria-label={t('Scollega {title}', { title: task.title })}
                className="inline-flex cursor-pointer border-0 bg-transparent p-1 text-faint hover:text-danger"
                onClick={() => onUnlink(id)}
              >
                <X size={13} />
              </button>
            </span>
          )
        })}
        {pending.map((name) => (
          <Chip key={name} active onClick={() => onDropPending?.(name)} title={t('Non creare')}>
            <Plus size={13} className="shrink-0" />
            <span className="truncate">{name}</span>
            <X size={13} className="shrink-0" />
          </Chip>
        ))}
      </div>
      <div className="grid-2">
        <select
          aria-label={t('Collega a un task esistente')}
          value=""
          disabled={open.length === 0}
          onChange={(event) => event.target.value && onLink(event.target.value)}
        >
          <option value="">{open.length === 0 ? t('Nessun task aperto') : t('Collega a un task…')}</option>
          {[
            [t('Stesso progetto'), here] as const,
            [t('Altri progetti'), elsewhere] as const
          ].map(
            ([label, list]) =>
              list.length > 0 && (
                <optgroup key={label} label={label}>
                  {list.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </optgroup>
              )
          )}
        </select>
        <div className="row">
          <input
            type="text"
            value={title}
            aria-label={t('Titolo del nuovo task')}
            placeholder={t('…o creane uno nuovo')}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              }
            }}
          />
          <button type="button" className="btn" onClick={create} disabled={!title.trim()}>
            {t('Aggiungi')}
          </button>
        </div>
      </div>
    </div>
  )
}
