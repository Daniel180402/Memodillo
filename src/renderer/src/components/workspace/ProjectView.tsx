import { Tabs } from '@base-ui/react/tabs'
import { Columns3, FileText, FolderOpen, Mic, Plus, SquareKanban } from 'lucide-react'
import { useMemo } from 'react'
import { DEFAULT_BOARD, columnLabel } from '@shared/boards'
import type { Board as BoardModel, Library, Task, TaskPatch, Workspace } from '@shared/types'
import { formatDate, formatDuration } from '../../format'
import { ALL_NOTES, UNFILED } from '../Sidebar'
import { Armadillo } from './Armadillo'
import { Board } from './Board'
import { ImportCard } from './ImportCard'
import { msg, t } from '@shared/i18n'
import { Chip, IconButton, cn } from './ui'

export type ProjectTab = 'all' | 'board' | 'pages' | 'recordings'

export interface Filters {
  query: string
  person: string | null
}

const TABS: Array<{ id: ProjectTab; label: string }> = [
  { id: 'all', label: msg('Tutto') },
  { id: 'board', label: 'Board' },
  { id: 'pages', label: msg('Appunti') },
  { id: 'recordings', label: msg('Registrazioni') }
]

type Entry =
  | { kind: 'task'; id: string; title: string; when: number; projectId: string | null; detail: string; text: string; task: Task }
  | { kind: 'page' | 'recording'; id: string; title: string; when: number; projectId: string | null; detail: string; text: string }

/** Ignores case and accents, as people type them. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function ProjectView({
  selection,
  library,
  workspace,
  tab,
  onTab,
  filters: { query, person },
  onFilter,
  boardId,
  onBoard,
  onEditBoard,
  onOpenTask,
  onOpenPage,
  onOpenRecording,
  onMoveTask,
  onNewTask,
  onNewPage,
  onNewRecording,
  onImported
}: {
  selection: string
  library: Library
  workspace: Workspace
  tab: ProjectTab
  onTab: (tab: ProjectTab) => void
  filters: Filters
  onFilter: (change: Partial<Filters>) => void
  /** The board on show, for a project with several. */
  boardId: string | undefined
  onBoard: (id: string) => void
  /** Null for a new one. */
  onEditBoard: (board: BoardModel | null) => void
  onOpenTask: (task: Task) => void
  onOpenPage: (id: string) => void
  onOpenRecording: (id: string) => void
  onMoveTask: (id: string, to: Pick<TaskPatch, 'status' | 'boardId' | 'columnId'>) => void
  onNewTask: (place: Pick<TaskPatch, 'status' | 'boardId' | 'columnId'>) => void
  onNewPage: () => void
  onNewRecording: () => void
  onImported: () => void
}): React.JSX.Element {
  const projectName = (id: string | null): string =>
    workspace.projects.find((project) => project.id === id)?.name ?? t('Senza progetto')
  const heading = selection === ALL_NOTES ? t('Tutti i progetti') : projectName(selection === UNFILED ? null : selection)
  const everything = selection === ALL_NOTES

  const scoped = useMemo(() => {
    const inScope = (projectId: string | null): boolean =>
      selection === ALL_NOTES || (selection === UNFILED ? projectId === null : projectId === selection)
    return {
      tasks: workspace.tasks.filter((task) => inScope(task.projectId)),
      pages: workspace.pages.filter((page) => inScope(page.projectId)),
      recordings: library.notes.filter((note) => inScope(note.folderId))
    }
  }, [selection, workspace, library])

  const people = useMemo(
    () => [...new Set(scoped.tasks.flatMap((task) => task.people))].sort((a, b) => a.localeCompare(b, 'it')),
    [scoped.tasks]
  )
  // Moving to another project can leave behind a person who is not in it.
  const activePerson = person && people.includes(person) ? person : null

  const words = plain(query).split(/\s+/).filter(Boolean)
  const matches = (text: string): boolean => {
    const haystack = plain(text)
    return words.every((word) => haystack.includes(word))
  }

  const tasks = scoped.tasks.filter(
    (task) =>
      (!activePerson || task.people.includes(activePerson)) &&
      matches([task.title, task.note, task.people.join(' '), projectName(task.projectId)].join(' '))
  )
  const taskEntries: Entry[] = tasks.map((task) => ({
    kind: 'task',
    id: task.id,
    title: task.title,
    when: Math.max(task.lastActivityAt ?? 0, task.createdAt),
    projectId: task.projectId,
    detail: [columnLabel(task.columnName), task.people.join(', ')].filter(Boolean).join(' · '),
    text: task.note,
    task
  }))
  const pageEntries: Entry[] = scoped.pages
    .filter((page) => matches([page.title, page.excerpt, projectName(page.projectId)].join(' ')))
    .map((page) => ({
      kind: 'page',
      id: page.id,
      title: page.title,
      when: page.updatedAt,
      projectId: page.projectId,
      detail: '',
      text: page.excerpt
    }))
  const recordingEntries: Entry[] = scoped.recordings
    .filter((note) => matches([note.title, note.excerpt, projectName(note.folderId)].join(' ')))
    .map((note) => ({
      kind: 'recording',
      id: note.id,
      title: note.title,
      when: note.createdAt,
      projectId: note.folderId,
      detail: formatDuration(note.durationMs),
      text: note.excerpt
    }))

  const latest = (list: Entry[]): Entry[] => [...list].sort((a, b) => b.when - a.when)
  const listed: Entry[] =
    tab === 'pages'
      ? everything
        ? latest(pageEntries)
        : pageEntries
      : tab === 'recordings'
        ? recordingEntries
        : // Only tasks have people, so filtering by one leaves just them.
          latest(activePerson ? taskEntries : [...taskEntries, ...pageEntries, ...recordingEntries])

  const pending = scoped.tasks.filter((task) => task.status !== 'done').length
  const counts: Record<ProjectTab, string> = {
    all: String(scoped.tasks.length + scoped.pages.length + scoped.recordings.length),
    board: pending === 1 ? t('1 aperto') : t('{pending} aperti', { pending }),
    pages: String(scoped.pages.length),
    recordings: String(scoped.recordings.length)
  }

  const open = (entry: Entry): void => {
    if (entry.kind === 'task') onOpenTask(entry.task)
    else if (entry.kind === 'page') onOpenPage(entry.id)
    else onOpenRecording(entry.id)
  }

  /** Null across projects and for unfiled tasks, which have the usual columns. */
  const project = workspace.projects.find((candidate) => candidate.id === selection) ?? null
  const board = project?.boards.find((candidate) => candidate.id === boardId) ?? project?.boards[0] ?? null
  const boardsOf = (projectId: string | null): BoardModel[] =>
    workspace.projects.find((candidate) => candidate.id === projectId)?.boards ?? [DEFAULT_BOARD]

  const untouched =
    workspace.projects.length + workspace.tasks.length + workspace.pages.length + library.notes.length === 0

  return (
    <Tabs.Root value={tab} onValueChange={(value) => onTab(value as ProjectTab)} className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {everything && <Armadillo />}
        <h1 className="m-0 min-w-0 truncate">{heading}</h1>
        <IconButton
          label={/Mac/.test(navigator.platform) ? t('Mostra nel Finder') : t('Apri la cartella')}
          onClick={() =>
            void window.memodillo.workspace.reveal(selection === ALL_NOTES || selection === UNFILED ? null : selection)
          }
        >
          <FolderOpen size={16} />
        </IconButton>
        <span className="spacer" />
        <button type="button" className="btn inline-flex items-center gap-1.5" onClick={() => onNewTask(tab === 'board' && board ? { boardId: board.id } : {})}>
          <Plus size={15} /> Task
        </button>
        <button type="button" className="btn inline-flex items-center gap-1.5" onClick={onNewPage}>
          <Plus size={15} /> {t('Appunto')}
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs.List className="relative flex gap-1 rounded-xl border border-line bg-panel p-1">
          <Tabs.Indicator className="absolute top-1 left-0 z-0 h-[calc(100%-8px)] w-(--active-tab-width) translate-x-(--active-tab-left) rounded-lg bg-field transition-all duration-200" />
          {TABS.map((item) => (
            <Tabs.Tab
              key={item.id}
              value={item.id}
              className="z-1 cursor-pointer rounded-lg border-0 bg-transparent px-3 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent data-active:text-ink"
            >
              {t(item.label)} <span className="text-faint tabular-nums">{counts[item.id]}</span>
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <input
          type="search"
          className="w-auto min-w-48 flex-1"
          placeholder={t('Filtra per parola')}
          aria-label={t('Filtra per parola')}
          value={query}
          onChange={(event) => onFilter({ query: event.target.value })}
        />
      </div>

      {tab === 'board' && project && board && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={t('Board del progetto')}>
          {project.boards.length > 1 &&
            project.boards.map((item) => (
              <Chip key={item.id} active={item === board} onClick={() => onBoard(item.id)}>
                <span className="truncate">{item.name}</span>
                <span className="text-faint tabular-nums">
                  {scoped.tasks.filter((task) => task.boardId === item.id && task.status !== 'done').length}
                </span>
              </Chip>
            ))}
          <button
            type="button"
            className="btn btn--ghost inline-flex items-center gap-1.5 py-1 text-[12.5px]"
            onClick={() => onEditBoard(board)}
          >
            <Columns3 size={14} /> {t('Modifica colonne')}
          </button>
          <button
            type="button"
            className="btn btn--ghost inline-flex items-center gap-1.5 py-1 text-[12.5px]"
            onClick={() => onEditBoard(null)}
          >
            <Plus size={14} /> {t('Nuova board')}
          </button>
        </div>
      )}
      {tab === 'board' && !project && workspace.projects.length > 0 && (
        <p className="m-0 mb-3 text-[12.5px] text-faint">
          {everything
            ? t('Qui i task di tutte le board, raggruppati per tipo. Per cambiare le colonne apri un progetto.')
            : t('Per avere colonne su misura, sposta i task in un progetto.')}
        </p>
      )}

      {people.length > 0 && (tab === 'all' || tab === 'board') && (
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label={t('Filtra per persona')}>
          {people.map((name) => (
            <Chip key={name} active={name === activePerson} onClick={() => onFilter({ person: name === activePerson ? null : name })}>
              {name}
            </Chip>
          ))}
        </div>
      )}

      <Tabs.Panel value={tab} className="flex min-h-0 flex-1 flex-col outline-none">
        {untouched && tab !== 'board' ? (
          <div className="mx-auto w-full max-w-[720px]">
            <ImportCard onImported={onImported} />
          </div>
        ) : tab === 'board' ? (
          <Board
            key={board ? `${selection}/${board.id}` : 'usual'}
            columns={(board ?? DEFAULT_BOARD).columns}
            columnOf={(task) => (board ? task.columnId : task.status)}
            accepts={(id, column) => {
              if (board) return true
              const task = workspace.tasks.find((candidate) => candidate.id === id)
              const home = boardsOf(task?.projectId ?? null).find((candidate) => candidate.id === task?.boardId)
              return home?.columns.some((candidate) => candidate.kind === column.kind) ?? false
            }}
            tasks={board ? tasks.filter((task) => task.boardId === board.id) : tasks}
            projects={workspace.projects}
            showProject={everything}
            onOpen={onOpenTask}
            onMove={(id, column) =>
              onMoveTask(id, board ? { boardId: board.id, columnId: column.id } : { status: column.kind })
            }
            onAdd={(column) => onNewTask(board ? { boardId: board.id, columnId: column.id } : { status: column.kind })}
          />
        ) : listed.length === 0 ? (
          <div className="empty">
            <div className="empty__title">{query || activePerson ? t('Nessun risultato') : t('Qui non c’è ancora niente')}</div>
            <p>{query || activePerson ? t('Prova con altre parole o togli un filtro.') : t('Crea un task, un appunto o avvia una registrazione.')}</p>
            {tab === 'recordings' && !query && (
              <button type="button" className="btn btn--primary" onClick={onNewRecording}>
                {t('Nuova registrazione')}
              </button>
            )}
          </div>
        ) : (
          <ul className="m-0 list-none p-0">
            {listed.map((entry) => (
              <li key={`${entry.kind}-${entry.id}`}>
                <Row entry={entry} project={everything ? projectName(entry.projectId) : undefined} onOpen={() => open(entry)} />
              </li>
            ))}
          </ul>
        )}
      </Tabs.Panel>
    </Tabs.Root>
  )
}

const ICON = { task: SquareKanban, page: FileText, recording: Mic }
const KIND = { task: 'Task', page: msg('Appunto'), recording: msg('Registrazione') }

function Row({ entry, project, onOpen }: { entry: Entry; project?: string; onOpen: () => void }): React.JSX.Element {
  const Icon = ICON[entry.kind]
  const closed = entry.kind === 'task' && entry.task.status === 'done'
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full cursor-pointer items-start gap-3 rounded-xl border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span title={t(KIND[entry.kind])} className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-field text-accent">
        <Icon size={15} aria-label={t(KIND[entry.kind])} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate font-medium', closed && 'text-muted line-through')}>{entry.title}</span>
        <span className="block truncate text-[12.5px] text-muted">
          {[project, entry.detail, entry.text].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="shrink-0 pt-0.5 text-[12px] text-faint tabular-nums">{formatDate(entry.when)}</span>
    </button>
  )
}
