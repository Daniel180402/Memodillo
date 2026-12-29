import {
  draggable,
  dropTargetForElements
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { Clock, ExternalLink, FileText, Mic, Plus } from 'lucide-react'
import { MotionConfig, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { colorOf, columnLabel } from '@shared/boards'
import { TASK_STATUSES, idleDays, isStale } from '@shared/tasks'
import type { BoardColumn, ColumnColor, Folder, Task } from '@shared/types'
import { t } from '@shared/i18n'
import { cn } from './ui'

export const DOT: Record<ColumnColor, string> = {
  orange: 'bg-accent',
  yellow: 'bg-warning',
  green: 'bg-success',
  blue: 'bg-sky-500',
  violet: 'bg-violet-500',
  red: 'bg-danger',
  grey: 'bg-faint'
}

/** The oldest news first, so what is stuck stays on top; closed ones by most recent. */
function inOrder(tasks: Task[], column: BoardColumn): Task[] {
  return [...tasks].sort((a, b) =>
    column.kind === 'done' ? (b.doneAt ?? 0) - (a.doneAt ?? 0) : a.createdAt - b.createdAt
  )
}

/** Closed tasks shown before asking for the rest. */
const CLOSED_SHOWN = 20

export function Board({
  columns,
  columnOf,
  accepts,
  tasks,
  projects,
  showProject,
  onOpen,
  onMove,
  onAdd
}: {
  columns: BoardColumn[]
  /** The id of the column a task is shown in. */
  columnOf: (task: Task) => string
  /** Whether a task can be dropped in a column. */
  accepts: (taskId: string, column: BoardColumn) => boolean
  tasks: Task[]
  projects: Folder[]
  showProject: boolean
  onOpen: (task: Task) => void
  onMove: (id: string, column: BoardColumn) => void
  onAdd: (column: BoardColumn) => void
}): React.JSX.Element {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18 }}>
      <div className="grid min-h-0 flex-1 auto-cols-[minmax(200px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
        {columns.map((column) => (
          <Column
            key={column.id}
            column={column}
            accepts={accepts}
            tasks={inOrder(tasks.filter((task) => columnOf(task) === column.id), column)}
            projects={projects}
            showProject={showProject}
            onOpen={onOpen}
            onMove={onMove}
            onAdd={onAdd}
          />
        ))}
      </div>
    </MotionConfig>
  )
}

function Column({
  column,
  accepts,
  tasks,
  projects,
  showProject,
  onOpen,
  onMove,
  onAdd
}: {
  column: BoardColumn
  accepts: (taskId: string, column: BoardColumn) => boolean
  tasks: Task[]
  projects: Folder[]
  showProject: boolean
  onOpen: (task: Task) => void
  onMove: (id: string, column: BoardColumn) => void
  onAdd: (column: BoardColumn) => void
}): React.JSX.Element {
  const element = useRef<HTMLElement>(null)
  // Read when a card is dropped, so that listening does not start over at every render.
  const latest = useRef({ onMove, accepts, column })
  latest.current = { onMove, accepts, column }
  const [over, setOver] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (!element.current) return undefined
    return dropTargetForElements({
      element: element.current,
      canDrop: ({ source }) =>
        typeof source.data.taskId === 'string' && latest.current.accepts(source.data.taskId, latest.current.column),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: ({ source }) => {
        setOver(false)
        if (source.data.columnId !== column.id) latest.current.onMove(source.data.taskId as string, latest.current.column)
      }
    })
  }, [column.id])

  const usual = TASK_STATUSES.find((status) => status.id === column.kind)
  const shown = column.kind === 'done' && !showAll ? tasks.slice(0, CLOSED_SHOWN) : tasks

  return (
    <section
      ref={element}
      aria-label={columnLabel(column.name)}
      className={cn(
        'flex min-h-60 min-w-0 flex-col rounded-2xl border border-line bg-panel transition-colors',
        over && 'border-accent bg-accent-soft'
      )}
    >
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-2">
        <span className={cn('size-2 rounded-full', DOT[colorOf(column)])} />
        <span className="min-w-0 truncate text-[13px] font-semibold" title={columnLabel(column.name)}>{columnLabel(column.name)}</span>
        <span className="text-[12px] text-faint tabular-nums">{tasks.length}</span>
        <button
          type="button"
          title={t('Nuovo task: {name}', { name: columnLabel(column.name) })}
          aria-label={t('Nuovo task: {name}', { name: columnLabel(column.name) })}
          onClick={() => onAdd(column)}
          className="ml-auto inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-faint hover:bg-field hover:text-ink"
        >
          <Plus size={15} />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {shown.map((task) => (
          <Card
            key={task.id}
            task={task}
            columnId={column.id}
            project={showProject ? projects.find((project) => project.id === task.projectId)?.name : undefined}
            onOpen={() => onOpen(task)}
          />
        ))}
        {tasks.length === 0 && <p className="m-0 px-2 py-4 text-[12.5px] text-faint">{usual?.label === column.name ? t(usual.hint) : t('Nessun task')}</p>}
        {shown.length < tasks.length && (
          <button type="button" className="btn btn--ghost" onClick={() => setShowAll(true)}>
            {t('Mostra altri {count}', { count: tasks.length - shown.length })}
          </button>
        )}
      </div>
    </section>
  )
}

function Card({
  task,
  columnId,
  project,
  onOpen
}: {
  task: Task
  columnId: string
  project?: string
  onOpen: () => void
}): React.JSX.Element {
  const element = useRef<HTMLButtonElement>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!element.current) return undefined
    return draggable({
      element: element.current,
      getInitialData: () => ({ taskId: task.id, columnId }),
      onDragStart: () => setDragging(true),
      onDrop: () => setDragging(false)
    })
  }, [task.id, columnId])

  const now = Date.now()
  const days = idleDays(task, now)
  const stale = isStale(task, now)

  return (
    <motion.div layout="position" layoutId={task.id}>
      <button
        ref={element}
        type="button"
        onClick={onOpen}
        className={cn(
          'block w-full cursor-pointer rounded-xl border border-line bg-raised px-3 py-2.5 text-left transition-[border-color,opacity] hover:border-line-strong focus-visible:outline-2 focus-visible:outline-accent',
          dragging && 'opacity-40'
        )}
      >
        <span
          className={cn(
            'block text-[13.5px] leading-snug font-medium break-words',
            task.status === 'done' && 'text-muted line-through'
          )}
        >
          {task.title}
        </span>
        {(project || task.people.length > 0) && (
          <span className="mt-1 block truncate text-[12px] text-muted">
            {[project, task.people.join(', ')].filter(Boolean).join(' · ')}
          </span>
        )}
        {(task.recordings.length > 0 || task.pages.length > 0 || task.link || (task.status !== 'done' && days > 0)) && (
          <span className="mt-2 flex items-center gap-3 text-[12px] text-faint">
            {task.recordings.length > 0 && (
              <span className="inline-flex items-center gap-1" title={t('Registrazioni collegate')}>
                <Mic size={12} /> {task.recordings.length}
              </span>
            )}
            {task.pages.length > 0 && (
              <span className="inline-flex items-center gap-1" title={t('Appunti collegati')}>
                <FileText size={12} /> {task.pages.length}
              </span>
            )}
            {task.link && <ExternalLink size={12} aria-label={t('Ha un link')} />}
            {task.status !== 'done' && days > 0 && (
              <span
                className={cn('ml-auto inline-flex items-center gap-1 tabular-nums', stale && 'font-medium text-danger')}
                title={stale ? t('Fermo da troppo') : t('Giorni senza novità')}
              >
                <Clock size={12} /> {days} g
              </span>
            )}
          </span>
        )}
      </button>
    </motion.div>
  )
}
