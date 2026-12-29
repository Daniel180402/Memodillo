import { Check, Copy, ExternalLink, FileText, Mic, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { DEFAULT_BOARD, columnLabel, equivalent, placeById, type Place } from '@shared/boards'
import { reminderText } from '@shared/tasks'
import type { Board, NoteMeta, PageMeta, Project, Task } from '@shared/types'
import { t } from '@shared/i18n'
import { Modal } from './ui'

export type TaskDraft = Pick<
  Task,
  'title' | 'projectId' | 'status' | 'boardId' | 'columnId' | 'people' | 'link' | 'note' | 'recordings' | 'pages'
>

export function TaskDialog({
  task,
  initial,
  projects,
  recordings,
  pages,
  onSave,
  onDelete,
  onOpenRecording,
  onOpenPage,
  onClose
}: {
  /** The task being edited; null for a new one. */
  task: Task | null
  initial: TaskDraft
  projects: Project[]
  recordings: NoteMeta[]
  pages: PageMeta[]
  onSave: (draft: TaskDraft) => Promise<void>
  onDelete: () => void
  onOpenRecording: (id: string) => void
  onOpenPage: (id: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(initial)
  const [people, setPeople] = useState(initial.people.join(', '))
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const set = (changes: Partial<TaskDraft>): void => setDraft((previous) => ({ ...previous, ...changes }))

  const boardsOf = (projectId: string | null): Board[] =>
    projects.find((project) => project.id === projectId)?.boards ?? [DEFAULT_BOARD]
  const boards = boardsOf(draft.projectId)
  const places = boards.flatMap((board) => board.columns.map((column) => ({ board, column })))
  const place = placeById(boards, draft.boardId, draft.columnId) ?? places[0]
  const moveTo = ({ board, column }: Place): Partial<TaskDraft> => ({
    boardId: board.id,
    columnId: column.id,
    status: column.kind
  })

  const names = people.split(',').map((name) => name.trim()).filter(Boolean)
  const link = draft.link.trim()
  const validLink = link === '' || /^https?:\/\/[^\s/]+/i.test(link)

  const save = async (): Promise<void> => {
    if (!draft.title.trim() || !validLink || saving) return
    setSaving(true)
    try {
      await onSave({ ...draft, people: names, link })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={task ? 'Task' : t('Nuovo task')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label className="field">
          <span>{t('Titolo')}</span>
          <input
            type="text"
            autoFocus={!task}
            value={draft.title}
            maxLength={200}
            placeholder={t('Es. Risposta di Paolo sul deploy')}
            onChange={(event) => set({ title: event.target.value })}
          />
        </label>
        <div className="grid-2">
          <label className="field">
            <span>{t('Progetto')}</span>
            <select
              value={draft.projectId ?? ''}
              onChange={(event) => {
                const projectId = event.target.value || null
                set({ projectId, ...moveTo(equivalent(boardsOf(projectId), place)) })
              }}
            >
              <option value="">{t('Senza progetto')}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('Stato')}</span>
            <select
              value={places.findIndex(({ board, column }) => board === place.board && column === place.column)}
              onChange={(event) => set(moveTo(places[Number(event.target.value)]))}
            >
              {boards.map((board) => {
                const options = places.map((option, index) =>
                  option.board === board ? (
                    <option key={option.column.id} value={index}>
                      {columnLabel(option.column.name)}
                    </option>
                  ) : null
                )
                return boards.length > 1 ? (
                  <optgroup key={board.id} label={board.name}>
                    {options}
                  </optgroup>
                ) : (
                  options
                )
              })}
            </select>
          </label>
        </div>
        <label className="field">
          <span>{t('Persone, separate da virgola')}</span>
          <input type="text" value={people} onChange={(event) => setPeople(event.target.value)} />
        </label>
        <label className="field">
          <span>Link</span>
          <div className="row">
            <input
              type="text"
              value={draft.link}
              placeholder={'https://…'}
              aria-invalid={!validLink}
              onChange={(event) => set({ link: event.target.value })}
            />
            {link && validLink && (
              <a className="btn inline-flex items-center" href={link} target="_blank" rel="noreferrer" aria-label={t('Apri il link')}>
                <ExternalLink size={15} />
              </a>
            )}
          </div>
          {!validLink && <span className="text-danger">{t('Il link deve iniziare con http:// o https://')}</span>}
        </label>
        <label className="field">
          <span>{t('Nota')}</span>
          <textarea value={draft.note} style={{ minHeight: 90 }} onChange={(event) => set({ note: event.target.value })} />
        </label>

        <Links
          label={t('Registrazioni')}
          icon={<Mic size={13} />}
          linked={draft.recordings}
          options={recordings.map((item) => ({ id: item.id, title: item.title, projectId: item.folderId }))}
          projectId={draft.projectId}
          onChange={(ids) => set({ recordings: ids })}
          onOpen={task ? onOpenRecording : undefined}
        />
        <Links
          label={t('Appunti')}
          icon={<FileText size={13} />}
          linked={draft.pages}
          options={pages}
          projectId={draft.projectId}
          onChange={(ids) => set({ pages: ids })}
          onOpen={task ? onOpenPage : undefined}
        />

        <div className="row row--wrap" style={{ marginTop: 18 }}>
          <button type="submit" className="btn btn--primary" disabled={!draft.title.trim() || !validLink || saving}>
            {saving ? t('Salvataggio…') : task ? t('Salva') : t('Crea task')}
          </button>
          {draft.status === 'waiting' && (
            <button
              type="button"
              className="btn inline-flex items-center gap-2"
              title={reminderText({ title: draft.title, people: names })}
              onClick={() => {
                void navigator.clipboard
                  .writeText(reminderText({ title: draft.title, people: names }))
                  .then(() => setCopied(true))
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? t('Copiato') : t('Copia sollecito')}
            </button>
          )}
          <span className="spacer" />
          {task && (
            <button type="button" className="btn btn--danger inline-flex items-center gap-2" onClick={onDelete}>
              <Trash2 size={14} /> {t('Elimina')}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}

function Links({
  label,
  icon,
  linked,
  options,
  projectId,
  onChange,
  onOpen
}: {
  label: string
  icon: React.ReactNode
  linked: string[]
  options: Array<{ id: string; title: string; projectId: string | null }>
  projectId: string | null
  onChange: (ids: string[]) => void
  onOpen?: (id: string) => void
}): React.JSX.Element {
  const available = options.filter((option) => !linked.includes(option.id))
  const here = available.filter((option) => option.projectId === projectId)
  const elsewhere = available.filter((option) => option.projectId !== projectId)
  const items = (list: typeof options): React.JSX.Element[] =>
    list.map((option) => (
      <option key={option.id} value={option.id}>
        {option.title}
      </option>
    ))
  return (
    <div className="field">
      <span>{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        {linked.map((id) => {
          const found = options.find((option) => option.id === id)
          // Deleted meanwhile: nothing to show, and the link is harmless.
          if (!found) return null
          return (
            <span
              key={id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-raised py-1 pr-1.5 pl-3 text-[12.5px]"
            >
              {icon}
              {onOpen ? (
                <button
                  type="button"
                  className="max-w-56 cursor-pointer truncate border-0 bg-transparent p-0 hover:underline"
                  onClick={() => onOpen(id)}
                >
                  {found.title}
                </button>
              ) : (
                <span className="max-w-56 truncate">{found.title}</span>
              )}
              <button
                type="button"
                aria-label={t('Scollega {title}', { title: found.title })}
                className="inline-flex cursor-pointer rounded-full border-0 bg-transparent p-0.5 text-faint hover:text-danger"
                onClick={() => onChange(linked.filter((other) => other !== id))}
              >
                <X size={13} />
              </button>
            </span>
          )
        })}
        {available.length > 0 && (
          <select
            aria-label={t('Collega {v1}', { v1: label.toLowerCase() })}
            value=""
            className="w-auto max-w-56 py-1 text-[12.5px]"
            onChange={(event) => event.target.value && onChange([...linked, event.target.value])}
          >
            <option value="">{t('+ Collega…')}</option>
            {here.length > 0 && <optgroup label={t('Stesso progetto')}>{items(here)}</optgroup>}
            {elsewhere.length > 0 && <optgroup label={t('Altri progetti')}>{items(elsewhere)}</optgroup>}
          </select>
        )}
        {available.length === 0 && linked.length === 0 && (
          <span className="text-[12.5px] text-faint">{t('Ancora niente da collegare')}</span>
        )}
      </div>
    </div>
  )
}
