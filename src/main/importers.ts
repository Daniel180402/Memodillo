/**
 * Brings in what the three original apps hold. Everything is copied: the
 * sources are only ever read. Ids are kept, so importing twice adds nothing.
 */
import { createHash } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ImportReport, NoteMeta, NoteNaming, TaskStatus } from '@shared/types'
import { t } from '@shared/i18n'
import { SUMMARY_FILE, TRANSCRIPT_FILE, idFromPath, type Vault } from './vault'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const emptyReport = (): ImportReport => ({
  projects: 0,
  recordings: 0,
  pages: 0,
  tasks: 0,
  skipped: 0,
  failed: []
})

/** On APFS this shares the blocks until either copy changes: no space, no wait. */
const clone = (from: string, to: string): Promise<void> => copyFile(from, to, constants.COPYFILE_FICLONE)

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

/** Projects are matched by name, which is what the three apps have in common. */
async function projectFinder(
  vault: Vault,
  report: ImportReport
): Promise<(name: string, id?: string, createdAt?: number) => Promise<string | null>> {
  const key = (name: string): string => name.trim().normalize('NFC').toLowerCase()
  const existing = await vault.projects()
  const known = new Map(existing.map(({ item }) => [key(item.name), item.id]))
  const ids = new Set(existing.map(({ item }) => item.id))
  return async (name, id, createdAt) => {
    if (!name.trim()) return null
    const found = known.get(key(name))
    if (found) return found
    // Already imported and renamed since: follow it instead of making a double.
    if (id && ids.has(id)) return id
    const project = await vault.createProject(name, id && UUID.test(id) ? id : undefined, createdAt)
    known.set(key(name), project.id)
    known.set(key(project.name), project.id)
    ids.add(project.id)
    report.projects += 1
    return project.id
  }
}

interface NoteBroLibrary {
  folders: Array<{ id: string; name: string; createdAt: number }>
  notes: NoteMeta[]
}

/** `source` is NoteBro's data folder, the one holding library.json. */
export async function importNoteBro(source: string, vault: Vault, naming: NoteNaming): Promise<ImportReport> {
  const report = emptyReport()
  const library = await readJson<NoteBroLibrary>(join(source, 'library.json'))
  const projectFor = await projectFinder(vault, report)
  const projects = new Map<string, string | null>()
  for (const folder of library.folders) {
    projects.set(folder.id, await projectFor(folder.name, folder.id, folder.createdAt))
  }

  const present = new Set((await vault.recordings()).map(({ item }) => item.id))
  for (const note of library.notes) {
    if (present.has(note.id)) {
      report.skipped += 1
      continue
    }
    const from = note.dir ?? join(source, 'notes', note.id)
    try {
      await vault.addRecording(
        { ...note, folderId: note.folderId ? (projects.get(note.folderId) ?? null) : null },
        naming,
        async (dir) => {
          await clone(join(from, 'summary.md'), join(dir, SUMMARY_FILE))
          if (existsSync(join(from, 'transcript.json'))) {
            await clone(join(from, 'transcript.json'), join(dir, TRANSCRIPT_FILE))
          }
          const audio = ['audio.webm', 'audio.wav'].find((name) => existsSync(join(from, name)))
          if (audio) await clone(join(from, audio), join(dir, audio))
          return {
            hasAudio: Boolean(audio),
            audioFormat: audio === 'audio.webm' ? 'webm' : audio ? 'wav' : undefined
          }
        }
      )
      report.recordings += 1
    } catch {
      report.failed.push(note.title)
    }
  }
  return report
}

/** Downloaded models weigh gigabytes: reuse NoteBro's instead of fetching them again. */
export async function importModels(source: string, target: string): Promise<number> {
  let copied = 0
  for (const entry of await readdir(source, { withFileTypes: true }).catch(() => [])) {
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) {
      copied += await importModels(from, to)
    } else if (entry.isFile() && !existsSync(to)) {
      await mkdir(target, { recursive: true })
      await clone(from, to)
      copied += 1
    }
  }
  return copied
}

interface PaperManifest {
  id?: string
  createdAt?: string
  pages?: Array<{ id: string; title: string; fileName: string; createdAt: string }>
}

/** `source` is Piece of Paper's library, one folder per notebook. */
export async function importPieceOfPaper(source: string, vault: Vault): Promise<ImportReport> {
  const report = emptyReport()
  const projectFor = await projectFinder(vault, report)
  const present = new Set((await vault.pages()).map(({ item }) => item.id))

  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const dir = join(source, entry.name)
    const manifest = await readJson<PaperManifest>(join(dir, '.paper.json')).catch((): PaperManifest => ({}))
    const listed = manifest.pages ?? []
    const files = (await readdir(dir)).filter(
      (name) => /\.md$/i.test(name) && !name.startsWith('.') && name.toLowerCase() !== 'indice.md'
    )
    // Pages keep the order of the index; files it does not know come after.
    const position = (name: string): number => {
      const index = listed.findIndex((page) => page.fileName === name)
      return index < 0 ? listed.length : index
    }
    files.sort((a, b) => position(a) - position(b) || a.localeCompare(b, 'it'))

    const projectId = await projectFor(entry.name, manifest.id?.toLowerCase(), Date.parse(manifest.createdAt ?? '') || undefined)
    const order: string[] = []
    for (const name of files) {
      const page = listed.find((candidate) => candidate.fileName === name)
      const id = page?.id.toLowerCase() ?? idFromPath(`piece-of-paper/${entry.name}/${name}`)
      if (present.has(id)) {
        report.skipped += 1
        continue
      }
      try {
        await vault.createPage({
          id,
          projectId,
          title: page?.title.trim() || name.replace(/\.md$/i, ''),
          body: await readFile(join(dir, name), 'utf8'),
          createdAt: Date.parse(page?.createdAt ?? '') || undefined
        })
        order.push(id)
        report.pages += 1
      } catch {
        report.failed.push(`${entry.name}/${name}`)
      }
    }
    if (projectId && order.length > 0) {
      const project = (await vault.projects()).find(({ item }) => item.id === projectId)
      await vault.setPageOrder(projectId, [...(project?.manifest.pageOrder ?? []), ...order])
    }
  }
  return report
}

interface ExportedItem {
  id: string
  title: string
  kind: string
  project?: string | null
  people?: string | null
  link?: string | null
  note?: string | null
  done?: boolean | null
  createdAt?: number | null
  doneAt?: number | null
  lastActivityAt?: number | null
  nextCheckAt?: number | null
}

/** Reads the JSON that "Aspetta cosa dovevo Fare?" exports from its settings. */
export async function importTasks(json: string, vault: Vault): Promise<ImportReport> {
  const report = emptyReport()
  const items: unknown = JSON.parse(json)
  if (!Array.isArray(items)) throw new Error(t('Il file non contiene un elenco di punti.'))
  const projectFor = await projectFinder(vault, report)
  const present = new Set((await vault.tasks()).map(({ item }) => item.id))

  for (const [index, item] of (items as ExportedItem[]).entries()) {
    const title = typeof item?.title === 'string' ? item.title.trim() : ''
    if (!title || !item.id) {
      report.failed.push(t('punto n. {v1}', { v1: index + 1 }))
      continue
    }
    const id = UUID.test(item.id)
      ? item.id.toLowerCase()
      : idFromPath(`punti/${createHash('sha1').update(item.id).digest('hex')}`)
    if (present.has(id)) {
      report.skipped += 1
      continue
    }
    const status: TaskStatus = item.done ? 'done' : item.kind === 'attesa' ? 'waiting' : 'todo'
    try {
      await vault.createTask({
        id,
        title,
        status,
        projectId: await projectFor(item.project ?? ''),
        people: (item.people ?? '').split(',').map((name) => name.trim()).filter(Boolean),
        link: item.link ?? '',
        note: item.note ?? '',
        createdAt: item.createdAt ?? undefined,
        doneAt: item.done ? (item.doneAt ?? undefined) : null,
        lastActivityAt: item.lastActivityAt ?? null,
        nextCheckAt: item.nextCheckAt ?? null
      })
      present.add(id)
      report.tasks += 1
    } catch {
      report.failed.push(title)
    }
  }
  return report
}
