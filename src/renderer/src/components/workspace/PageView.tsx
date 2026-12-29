import { ArrowLeft, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Folder, Page, Task } from '@shared/types'
import { formatDate } from '../../format'
import { MarkdownEditor } from './MarkdownEditor'
import { TaskLinker } from './TaskLinker'
import { IconButton } from './ui'

/** Pause in typing after which the text is written to disk. */
const SAVE_AFTER_MS = 500

export function PageView({
  page,
  projects,
  tasks,
  onSaved,
  onError,
  onBack,
  onDelete,
  onLink,
  onUnlink,
  onCreateTask,
  onOpenTask
}: {
  page: Page
  projects: Folder[]
  tasks: Task[]
  onSaved: (page: Page) => void
  onError: (message: string) => void
  onBack: () => void
  onDelete: () => void
  onLink: (taskId: string) => void
  onUnlink: (taskId: string) => void
  onCreateTask: (title: string) => void
  onOpenTask: (task: Task) => void
}): React.JSX.Element {
  const [title, setTitle] = useState(page.title)
  const [body, setBody] = useState(page.body)
  const [saved, setSaved] = useState(true)
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current)
    const text = pending.current
    if (text === null) return
    pending.current = null
    try {
      onSaved(await window.memodillo.pages.update(page.id, { body: text }))
      if (pending.current === null) setSaved(true)
    } catch (error) {
      // Keep the text waiting, so the next pause or closing the page tries again.
      pending.current ??= text
      onError(`La pagina non è stata salvata: ${(error as Error).message}`)
    }
  }, [page.id, onSaved, onError])

  const latest = useRef(flush)
  latest.current = flush

  // Leaving the page or closing the window must not lose the last words.
  useEffect(() => {
    const now = (): void => void latest.current()
    const refresh = (): void => {
      if (pending.current !== null) return
      void window.memodillo.pages.get(page.id).then((fresh) => {
        if (fresh && pending.current === null) setBody(fresh.body)
      })
    }
    window.addEventListener('blur', now)
    window.addEventListener('pagehide', now)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('blur', now)
      window.removeEventListener('pagehide', now)
      window.removeEventListener('focus', refresh)
      now()
    }
  }, [page.id])

  const edit = (text: string): void => {
    if (text === body && pending.current === null) return
    setBody(text)
    setSaved(false)
    pending.current = text
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }

  const update = (patch: { title?: string; projectId?: string | null }): void => {
    void (async () => {
      await flush()
      try {
        onSaved(await window.memodillo.pages.update(page.id, patch))
      } catch (error) {
        onError((error as Error).message)
      }
    })()
  }

  return (
    <article className="mx-auto w-full max-w-[760px]">
      <div className="mb-4 flex items-center gap-2">
        <button type="button" className="btn btn--ghost inline-flex items-center gap-1.5" onClick={onBack}>
          <ArrowLeft size={15} /> Indietro
        </button>
        <span className="spacer" />
        <span className="faint" role="status">
          {saved ? `Salvata · ${formatDate(page.updatedAt)}` : 'Salvataggio…'}
        </span>
        <select
          aria-label="Progetto"
          className="w-auto max-w-52"
          value={page.projectId ?? ''}
          onChange={(event) => update({ projectId: event.target.value || null })}
        >
          <option value="">Senza progetto</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
        <IconButton label="Elimina pagina" onClick={onDelete} className="hover:text-danger">
          <Trash2 size={16} />
        </IconButton>
      </div>

      <input
        type="text"
        aria-label="Titolo"
        value={title}
        placeholder="Senza titolo"
        className="mb-3 w-full border-0 bg-transparent p-0 text-[28px] font-bold tracking-tight shadow-none outline-none focus:shadow-none"
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => {
          if (!title.trim()) setTitle(page.title)
          else if (title.trim() !== page.title) update({ title })
        }}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />

      <details className="mb-5 border-b border-line pb-3" open={tasks.some((task) => task.pages.includes(page.id))}>
        <summary className="cursor-pointer text-[12.5px] text-muted">
          Task collegati ({tasks.filter((task) => task.pages.includes(page.id)).length})
        </summary>
        <div className="mt-3">
          <TaskLinker
            tasks={tasks}
            linked={tasks.filter((task) => task.pages.includes(page.id)).map((task) => task.id)}
            projectId={page.projectId}
            onLink={onLink}
            onUnlink={onUnlink}
            onCreate={onCreateTask}
            onOpen={onOpenTask}
          />
        </div>
      </details>

      <MarkdownEditor value={body} onChange={edit} />
    </article>
  )
}
