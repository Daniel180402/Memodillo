/**
 * The projects on disk, shared by recordings, pages and tasks:
 *
 *   <root>/
 *     Telethon/
 *       .progetto.json              id of the project, order of its pages
 *       Appunti/Kickoff.md          one page
 *       Task/Risposta sul deploy.md one task, its fields in the YAML header
 *       Registrazioni/Call con Paolo/
 *         registrazione.json  riassunto.md  trascrizione.json  audio.webm
 *     Senza progetto/               same sections, for what is not filed yet
 *
 * The files are the only truth: every read scans them, so changes made in the
 * Finder or in Obsidian simply show up. Only folders carrying a manifest count
 * as projects, so pointing the vault at a busy folder never adopts it.
 *
 * Free of Electron, so the test runner can exercise it.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import type {
  Folder,
  NoteMeta,
  NoteNaming,
  Page,
  PagePatch,
  Task,
  TaskPatch,
  TaskStatus,
  Workspace
} from '@shared/types'
import { formatDocument, parseDocument, type Properties } from './frontmatter'
import { noteFolderName, uniqueName } from './naming'

export const MANIFEST = '.progetto.json'
export const RECORDING_FILE = 'registrazione.json'
export const SUMMARY_FILE = 'riassunto.md'
export const TRANSCRIPT_FILE = 'trascrizione.json'
export const UNFILED_DIR = 'Senza progetto'

export type Section = 'Appunti' | 'Registrazioni' | 'Task'

/** What is written in the header, so the files read well on their own. */
const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'da fare',
  doing: 'in corso',
  waiting: 'in attesa',
  done: 'fatto'
}

interface Manifest {
  id: string
  createdAt: number
  /** Page ids in the order they are listed; pages not named come after. */
  pageOrder?: string[]
}

export interface Located<T> {
  item: T
  /** The Markdown file, or the folder of a recording. */
  path: string
}

export interface LocatedProject extends Located<Folder> {
  manifest: Manifest
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** A stable id for a file that carries none, e.g. one dropped in by hand. */
export function idFromPath(path: string): string {
  const hash = createHash('sha1').update(`memodillo:${path.normalize('NFC')}`).digest('hex')
  return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-')
}

export async function writeAtomic(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = join(dirname(path), `.${randomUUID()}.tmp`)
  await writeFile(temp, contents, 'utf8')
  await rename(temp, path)
}

/** rename(), or copy-then-delete when the target is on another disk. */
async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    await cp(from, to, { recursive: true, errorOnExist: true, force: false })
    await rm(from, { recursive: true, force: true })
  }
}

async function entries(dir: string, kind: 'file' | 'directory'): Promise<string[]> {
  const found = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return found
    .filter((entry) => !entry.name.startsWith('.') && (kind === 'file' ? entry.isFile() : entry.isDirectory()))
    .map((entry) => entry.name)
}

/** Same name for the filesystem: macOS and Windows ignore case, macOS accents' form. */
function sameName(a: string, b: string): boolean {
  return a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''

const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [])
    .map((entry) => text(entry).trim())
    .filter(Boolean)

const time = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : Date.parse(text(value))
  return Number.isFinite(parsed) ? parsed : null
}

const stamp = (value: number | null): string | undefined =>
  value === null ? undefined : new Date(value).toISOString()

function statusFrom(value: unknown): TaskStatus {
  const wanted = text(value).trim().toLowerCase()
  const found = (Object.keys(STATUS_LABEL) as TaskStatus[]).find(
    (status) => STATUS_LABEL[status] === wanted || status === wanted
  )
  return found ?? 'todo'
}

export function excerptOf(markdown: string): string {
  return markdown
    .replace(/[#*_`>=-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220)
}

const DEFAULT_TITLE = 'Senza titolo'

export interface VaultOptions {
  /** Moves something to the system's bin; deletions must stay recoverable. */
  trash: (path: string) => Promise<void>
  now?: () => number
}

export class Vault {
  private queue: Promise<unknown> = Promise.resolve()
  private readonly now: () => number

  constructor(
    readonly root: string,
    private readonly options: VaultOptions
  ) {
    this.now = options.now ?? Date.now
  }

  /** Runs changes one at a time: two renames picking the same free name would collide. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work)
    this.queue = run.catch(() => undefined)
    return run
  }

  // ---------- Reading ----------

  async projects(): Promise<LocatedProject[]> {
    const seen = new Set<string>()
    const found: LocatedProject[] = []
    for (const name of await entries(this.root, 'directory')) {
      if (sameName(name, UNFILED_DIR)) continue
      const path = join(this.root, name)
      const raw = await readFile(join(path, MANIFEST), 'utf8').catch(() => null)
      if (raw === null) continue
      let manifest: Partial<Manifest> = {}
      try {
        manifest = (JSON.parse(raw) as Partial<Manifest> | null) ?? {}
      } catch {
        // A damaged manifest still marks a project; its id is derived instead.
      }
      // A project duplicated in the Finder carries the id of the original.
      const id = manifest.id && UUID.test(manifest.id) && !seen.has(manifest.id) ? manifest.id : idFromPath(name)
      seen.add(id)
      const createdAt = time(manifest.createdAt) ?? 0
      found.push({
        path,
        item: { id, name, createdAt },
        manifest: { id, createdAt, pageOrder: list(manifest.pageOrder) }
      })
    }
    return found.sort((a, b) => a.item.name.localeCompare(b.item.name, 'it', { numeric: true }))
  }

  /** Every folder that can hold sections, the unfiled one last. */
  private async homes(): Promise<Array<{ projectId: string | null; path: string; pageOrder: string[] }>> {
    const projects = await this.projects()
    return [
      ...projects.map((project) => ({
        projectId: project.item.id as string | null,
        path: project.path,
        pageOrder: project.manifest.pageOrder ?? []
      })),
      { projectId: null, path: join(this.root, UNFILED_DIR), pageOrder: [] }
    ]
  }

  private async documents(
    section: Section
  ): Promise<Array<{ id: string; projectId: string | null; path: string; properties: Properties; body: string; title: string; createdAt: number; updatedAt: number; rank: number }>> {
    const seen = new Set<string>()
    const found = []
    for (const home of await this.homes()) {
      for (const name of await entries(join(home.path, section), 'file')) {
        if (!/\.md$/i.test(name)) continue
        const path = join(home.path, section, name)
        const [raw, info] = await Promise.all([
          readFile(path, 'utf8').catch(() => null),
          stat(path).catch(() => null)
        ])
        if (raw === null || !info) continue
        const { properties, body } = parseDocument(raw)
        const stored = text(properties.id)
        const id = stored && !seen.has(stored) ? stored : idFromPath(relative(this.root, path))
        seen.add(id)
        const rank = home.pageOrder.indexOf(id)
        found.push({
          id,
          projectId: home.projectId,
          path,
          properties,
          body,
          title: text(properties.titolo).trim() || name.replace(/\.md$/i, ''),
          createdAt: time(properties.creato) ?? Math.round(info.birthtimeMs || info.mtimeMs),
          updatedAt: Math.round(info.mtimeMs),
          rank: rank < 0 ? Number.MAX_SAFE_INTEGER : rank
        })
      }
    }
    return found
  }

  async pages(): Promise<Array<Located<Page>>> {
    const documents = await this.documents('Appunti')
    return documents
      .sort((a, b) => a.rank - b.rank || a.createdAt - b.createdAt)
      .map(({ id, projectId, path, title, createdAt, updatedAt, body }) => ({
        path,
        item: { id, projectId, title, createdAt, updatedAt, body, excerpt: excerptOf(body) }
      }))
  }

  async tasks(): Promise<Array<Located<Task>>> {
    const documents = await this.documents('Task')
    return documents
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(({ id, projectId, path, title, createdAt, properties, body }) => ({
        path,
        item: {
          id,
          projectId,
          title,
          status: statusFrom(properties.stato),
          people: list(properties.persone),
          link: text(properties.link),
          note: body.replace(/\s+$/, ''),
          createdAt,
          doneAt: time(properties.chiuso),
          lastActivityAt: time(properties.aggiornato),
          nextCheckAt: time(properties.richiedere),
          recordings: list(properties.registrazioni),
          pages: list(properties.appunti)
        }
      }))
  }

  async recordings(): Promise<Array<Located<NoteMeta>>> {
    const seen = new Set<string>()
    const found: Array<Located<NoteMeta>> = []
    for (const home of await this.homes()) {
      for (const name of await entries(join(home.path, 'Registrazioni'), 'directory')) {
        const path = join(home.path, 'Registrazioni', name)
        const raw = await readFile(join(path, RECORDING_FILE), 'utf8').catch(() => null)
        if (raw === null) continue
        try {
          const meta = JSON.parse(raw) as NoteMeta
          const id = UUID.test(meta.id) && !seen.has(meta.id) ? meta.id : idFromPath(relative(this.root, path))
          seen.add(id)
          found.push({ path, item: { ...meta, id, dir: path, folderId: home.projectId } })
        } catch {
          // Unreadable metadata: leave the folder alone, never guess over it.
        }
      }
    }
    return found.sort((a, b) => b.item.createdAt - a.item.createdAt)
  }

  async workspace(): Promise<Workspace> {
    const [projects, tasks, pages] = await Promise.all([this.projects(), this.tasks(), this.pages()])
    return {
      projects: projects.map((project) => project.item),
      tasks: tasks.map((task) => task.item),
      pages: pages.map(({ item: { body: _body, ...meta } }) => meta)
    }
  }

  // ---------- Projects ----------

  createProject(name: string, id: string = randomUUID(), createdAt: number = this.now()): Promise<Folder> {
    return this.exclusive(async () => {
      await mkdir(this.root, { recursive: true })
      const free = this.freeName(this.root, noteFolderName(name.trim() || 'Nuovo progetto', 'title'), '', undefined, [
        UNFILED_DIR
      ])
      await mkdir(join(this.root, free))
      await this.writeManifest(join(this.root, free), { id, createdAt })
      return { id, name: free, createdAt }
    })
  }

  renameProject(id: string, name: string): Promise<void> {
    return this.exclusive(async () => {
      if (!name.trim()) return
      const project = await this.requireProject(id)
      const free = this.freeName(this.root, noteFolderName(name, 'title'), '', project.path, [UNFILED_DIR])
      const target = join(this.root, free)
      if (target !== project.path) await move(project.path, target)
    })
  }

  /** Removes a project; what it held moves to the unfiled ones, nothing is lost. */
  removeProject(id: string): Promise<void> {
    return this.exclusive(async () => {
      const project = await this.requireProject(id)
      for (const section of ['Appunti', 'Task'] as const) {
        for (const name of await entries(join(project.path, section), 'file')) {
          await this.relocate(join(project.path, section, name), null, section)
        }
      }
      for (const name of await entries(join(project.path, 'Registrazioni'), 'directory')) {
        await this.relocate(join(project.path, 'Registrazioni', name), null, 'Registrazioni')
      }
      // Whatever else was in there goes to the bin with the folder.
      await this.options.trash(project.path)
    })
  }

  setPageOrder(projectId: string, pageOrder: string[]): Promise<void> {
    return this.exclusive(async () => {
      const project = await this.requireProject(projectId)
      await this.writeManifest(project.path, { ...project.manifest, pageOrder })
    })
  }

  private async writeManifest(path: string, manifest: Manifest): Promise<void> {
    await writeAtomic(join(path, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)
  }

  private async requireProject(id: string): Promise<LocatedProject> {
    const project = (await this.projects()).find((candidate) => candidate.item.id === id)
    if (!project) throw new Error('Progetto non trovato: forse è stato spostato o eliminato.')
    return project
  }

  private async sectionDir(projectId: string | null, section: Section): Promise<string> {
    const home = projectId === null ? join(this.root, UNFILED_DIR) : (await this.requireProject(projectId)).path
    const dir = join(home, section)
    await mkdir(dir, { recursive: true })
    return dir
  }

  /** A free name in `parent`; `current` counts as free, so an item can keep its own. */
  private freeName(
    parent: string,
    base: string,
    extension = '',
    current?: string,
    reserved: string[] = [],
    naming: NoteNaming = 'title'
  ): string {
    // Compared by name, not by asking the disk: Linux would accept two names that
    // differ only by case, and clash once the folder is synced to a Mac.
    const present = existsSync(parent) ? readdirSync(parent) : []
    const name = uniqueName(base, naming, (candidate) => {
      const file = `${candidate}${extension}`
      if (reserved.some((taken) => sameName(taken, file))) return true
      if (current && dirname(current) === parent && sameName(basename(current), file)) return false
      return present.some((taken) => sameName(taken, file))
    })
    return `${name}${extension}`
  }

  /** Moves a file or folder into a project's section, keeping its name when free. */
  private async relocate(path: string, projectId: string | null, section: Section): Promise<string> {
    const parent = await this.sectionDir(projectId, section)
    if (dirname(path) === parent) return path
    const extension = section === 'Registrazioni' ? '' : '.md'
    const base = extension ? basename(path).replace(/\.md$/i, '') : basename(path)
    const target = join(parent, this.freeName(parent, base, extension))
    await move(path, target)
    return target
  }

  // ---------- Pages and tasks ----------

  private async writeDocument(
    section: Section,
    projectId: string | null,
    title: string,
    properties: Properties,
    body: string,
    current?: string
  ): Promise<string> {
    const parent = await this.sectionDir(projectId, section)
    const base = noteFolderName(title, 'title')
    const target = join(parent, this.freeName(parent, base, '.md', current))
    // The file name is the title; keep the exact one only when it had to change.
    const titolo = base === title ? undefined : title
    if (current && current !== target) await move(current, target)
    await writeAtomic(target, formatDocument({ ...properties, titolo }, body))
    return target
  }

  createPage(input: { title: string; body?: string; projectId: string | null; id?: string; createdAt?: number }): Promise<Page> {
    return this.exclusive(async () => {
      const id = input.id ?? randomUUID()
      const createdAt = input.createdAt ?? this.now()
      const title = input.title.trim() || DEFAULT_TITLE
      const body = input.body ?? ''
      await this.writeDocument('Appunti', input.projectId, title, { id, creato: stamp(createdAt) }, body)
      return { id, projectId: input.projectId, title, body, createdAt, updatedAt: this.now(), excerpt: excerptOf(body) }
    })
  }

  async page(id: string): Promise<Page | null> {
    return (await this.pages()).find((page) => page.item.id === id)?.item ?? null
  }

  updatePage(id: string, patch: PagePatch): Promise<Page> {
    return this.exclusive(async () => {
      const found = (await this.pages()).find((page) => page.item.id === id)
      if (!found) throw new Error('Pagina non trovata: forse è stata spostata o eliminata.')
      const next = { ...found.item, ...patch }
      next.title = next.title.trim() || found.item.title
      // Fields added by other apps stay where they are.
      const { properties } = parseDocument(await readFile(found.path, 'utf8'))
      await this.writeDocument(
        'Appunti',
        next.projectId,
        next.title,
        { ...properties, id, creato: stamp(next.createdAt) },
        next.body,
        found.path
      )
      return { ...next, updatedAt: this.now(), excerpt: excerptOf(next.body) }
    })
  }

  deletePage(id: string): Promise<void> {
    return this.exclusive(async () => {
      const found = (await this.pages()).find((page) => page.item.id === id)
      if (found) await this.options.trash(found.path)
    })
  }

  private taskProperties(task: Task): Properties {
    return {
      id: task.id,
      stato: STATUS_LABEL[task.status],
      persone: task.people,
      link: task.link,
      creato: stamp(task.createdAt),
      aggiornato: stamp(task.lastActivityAt),
      chiuso: stamp(task.doneAt),
      richiedere: stamp(task.nextCheckAt),
      registrazioni: task.recordings,
      appunti: task.pages
    }
  }

  /** `fields` may carry dates and an id, which is how imported tasks keep theirs. */
  createTask(fields: Partial<Task> & { title: string }): Promise<Task> {
    return this.exclusive(async () => {
      const task: Task = {
        id: fields.id ?? randomUUID(),
        projectId: fields.projectId ?? null,
        title: fields.title.trim() || DEFAULT_TITLE,
        status: fields.status ?? 'todo',
        people: fields.people ?? [],
        link: fields.link ?? '',
        note: fields.note ?? '',
        createdAt: fields.createdAt ?? this.now(),
        doneAt: fields.doneAt ?? (fields.status === 'done' ? this.now() : null),
        lastActivityAt: fields.lastActivityAt ?? null,
        nextCheckAt: fields.nextCheckAt ?? null,
        recordings: fields.recordings ?? [],
        pages: fields.pages ?? []
      }
      await this.writeDocument('Task', task.projectId, task.title, this.taskProperties(task), task.note)
      return task
    })
  }

  updateTask(id: string, patch: TaskPatch): Promise<Task> {
    return this.exclusive(async () => {
      const found = (await this.tasks()).find((task) => task.item.id === id)
      if (!found) throw new Error('Task non trovato: forse è stato spostato o eliminato.')
      const before = found.item
      const next: Task = { ...before, ...patch, lastActivityAt: this.now() }
      next.title = next.title.trim() || before.title
      if (next.status === 'done' && before.status !== 'done') next.doneAt = this.now()
      if (next.status !== 'done') next.doneAt = null
      // Reopening restarts the count of idle days, so an old reminder date is void.
      if (before.status === 'done' && next.status !== 'done') next.nextCheckAt = patch.nextCheckAt ?? null
      const { properties } = parseDocument(await readFile(found.path, 'utf8'))
      await this.writeDocument(
        'Task',
        next.projectId,
        next.title,
        { ...properties, ...this.taskProperties(next) },
        next.note,
        found.path
      )
      return next
    })
  }

  deleteTask(id: string): Promise<void> {
    return this.exclusive(async () => {
      const found = (await this.tasks()).find((task) => task.item.id === id)
      if (found) await this.options.trash(found.path)
    })
  }

  // ---------- Recordings ----------

  /**
   * Creates a recording's folder and lets `fill` write its files. The metadata
   * goes last: a folder left half-written by a crash is never listed.
   */
  addRecording(
    meta: Omit<NoteMeta, 'dir'>,
    naming: NoteNaming,
    fill: (dir: string) => Promise<Partial<NoteMeta> | void>
  ): Promise<NoteMeta> {
    return this.exclusive(async () => {
      const parent = await this.sectionDir(meta.folderId, 'Registrazioni')
      const dir = join(parent, this.freeName(parent, noteFolderName(meta.title, naming), '', undefined, [], naming))
      await mkdir(dir)
      try {
        const complete: NoteMeta = { ...meta, ...(await fill(dir)), dir }
        await this.writeRecording(complete, dir)
        return complete
      } catch (error) {
        // Only what was just created here: the source of the files is elsewhere.
        await rm(dir, { recursive: true, force: true })
        throw error
      }
    })
  }

  updateRecording(
    id: string,
    naming: NoteNaming,
    patch: Partial<NoteMeta>,
    edit?: (dir: string) => Promise<void>,
    /** Names the folder again even if the title is the same, after a change of convention. */
    rename = false
  ): Promise<NoteMeta | null> {
    return this.exclusive(async () => {
      const found = (await this.recordings()).find((recording) => recording.item.id === id)
      if (!found) return null
      const next: NoteMeta = { ...found.item, ...patch, id }
      next.title = next.title.trim() || found.item.title
      const parent = await this.sectionDir(next.folderId, 'Registrazioni')
      const renamed = next.title !== found.item.title || dirname(found.path) !== parent || rename
      let dir = found.path
      if (renamed) {
        dir = join(parent, this.freeName(parent, noteFolderName(next.title, naming), '', found.path, [], naming))
        if (dir !== found.path) await move(found.path, dir)
      }
      await edit?.(dir)
      next.dir = dir
      await this.writeRecording(next, dir)
      return next
    })
  }

  deleteRecording(id: string): Promise<void> {
    return this.exclusive(async () => {
      const found = (await this.recordings()).find((recording) => recording.item.id === id)
      if (found) await this.options.trash(found.path)
    })
  }

  private async writeRecording(meta: NoteMeta, dir: string): Promise<void> {
    // Place and project are where the folder is, never a copy that could go stale.
    const { dir: _dir, folderId: _folderId, ...stored } = meta
    await writeAtomic(join(dir, RECORDING_FILE), `${JSON.stringify(stored, null, 2)}\n`)
  }
}
