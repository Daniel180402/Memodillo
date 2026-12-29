import {
  draggable,
  dropTargetForElements
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { Clock, ExternalLink, FileText, Mic, Plus } from 'lucide-react'
import { MotionConfig, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { TASK_STATUSES, idleDays, isStale } from '@shared/tasks'
import type { Folder, Task, TaskStatus } from '@shared/types'
import { cn } from './ui'

const DOT: Record<TaskStatus, string> = {
  todo: 'bg-accent',
  doing: 'bg-warning',
  waiting: 'bg-faint',
  done: 'bg-success'
}

/** The oldest news first, so what is stuck stays on top; closed ones by most recent. */
function inOrder(tasks: Task[], status: TaskStatus): Task[] {
  return tasks
    .filter((task) => task.status === status)
    .sort((a, b) =>
      status === 'done' ? (b.doneAt ?? 0) - (a.doneAt ?? 0) : a.createdAt - b.createdAt
    )
}

/** Closed tasks shown before asking for the rest. */
const CLOSED_SHOWN = 20

export function Board({
  tasks,
  projects,
  showProject,
  onOpen,
  onMove,
  onAdd
}: {
  tasks: Task[]
  projects: Folder[]
  showProject: boolean
  onOpen: (task: Task) => void
  onMove: (id: string, status: TaskStatus) => void
  onAdd: (status: TaskStatus) => void
}): React.JSX.Element {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18 }}>
      <div className="grid min-h-0 flex-1 auto-cols-[minmax(200px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
        {TASK_STATUSES.map((status) => (
          <Column
            key={status.id}
            status={status}
            tasks={inOrder(tasks, status.id)}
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
  status,
  tasks,
  projects,
  showProject,
  onOpen,
  onMove,
  onAdd
}: {
  status: (typeof TASK_STATUSES)[number]
  tasks: Task[]
  projects: Folder[]
  showProject: boolean
  onOpen: (task: Task) => void
  onMove: (id: string, status: TaskStatus) => void
  onAdd: (status: TaskStatus) => void
}): React.JSX.Element {
  const element = useRef<HTMLElement>(null)
  const move = useRef(onMove)
  move.current = onMove
  const [over, setOver] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (!element.current) return undefined
    return dropTargetForElements({
      element: element.current,
      canDrop: ({ source }) => typeof source.data.taskId === 'string',
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: ({ source }) => {
        setOver(false)
        if (source.data.status !== status.id) move.current(source.data.taskId as string, status.id)
      }
    })
  }, [status.id])

  const shown = status.id === 'done' && !showAll ? tasks.slice(0, CLOSED_SHOWN) : tasks

  return (
    <section
      ref={element}
      aria-label={status.label}
      className={cn(
        'flex min-h-60 min-w-0 flex-col rounded-2xl border border-line bg-panel transition-colors',
        over && 'border-accent bg-accent-soft'
      )}
    >
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-2">
        <span className={cn('size-2 rounded-full', DOT[status.id])} />
        <span className="text-[13px] font-semibold">{status.label}</span>
        <span className="text-[12px] text-faint tabular-nums">{tasks.length}</span>
        <button
          type="button"
          title={`Nuovo task: ${status.label}`}
          aria-label={`Nuovo task: ${status.label}`}
          onClick={() => onAdd(status.id)}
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
            project={showProject ? projects.find((project) => project.id === task.projectId)?.name : undefined}
            onOpen={() => onOpen(task)}
          />
        ))}
        {tasks.length === 0 && <p className="m-0 px-2 py-4 text-[12.5px] text-faint">{status.hint}</p>}
        {shown.length < tasks.length && (
          <button type="button" className="btn btn--ghost" onClick={() => setShowAll(true)}>
            Mostra altri {tasks.length - shown.length}
          </button>
        )}
      </div>
    </section>
  )
}

function Card({
  task,
  project,
  onOpen
}: {
  task: Task
  project?: string
  onOpen: () => void
}): React.JSX.Element {
  const element = useRef<HTMLButtonElement>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!element.current) return undefined
    return draggable({
      element: element.current,
      getInitialData: () => ({ taskId: task.id, status: task.status }),
      onDragStart: () => setDragging(true),
      onDrop: () => setDragging(false)
    })
  }, [task.id, task.status])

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
              <span className="inline-flex items-center gap-1" title="Registrazioni collegate">
                <Mic size={12} /> {task.recordings.length}
              </span>
            )}
            {task.pages.length > 0 && (
              <span className="inline-flex items-center gap-1" title="Appunti collegati">
                <FileText size={12} /> {task.pages.length}
              </span>
            )}
            {task.link && <ExternalLink size={12} aria-label="Ha un link" />}
            {task.status !== 'done' && days > 0 && (
              <span
                className={cn('ml-auto inline-flex items-center gap-1 tabular-nums', stale && 'font-medium text-danger')}
                title={stale ? 'Fermo da troppo' : 'Giorni senza novità'}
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
