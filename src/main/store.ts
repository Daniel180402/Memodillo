import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { shell } from 'electron'
import { DEFAULT_TEMPLATE } from '@shared/templates'
import type { Library, Note, Segment, Settings } from '@shared/types'
import { wavToWebm } from './compress'
import { logLine } from './log'
import { mixToMono } from './mixdown'
import { defaultVaultRoot, installerLanguageFile, root, settingsFile } from './paths'
import { INTERFACE_LANGUAGES, setLanguage, t, translate, type Language } from '@shared/i18n'
import { SUMMARY_FILE, TRANSCRIPT_FILE, Vault, excerptOf, writeAtomic } from './vault'

/** What a fresh start is filled with, in the words of the interface. */
function defaultsIn(language: Language): Pick<Settings, 'language' | 'speakerLabels'> & { ollama: string } {
  return {
    language,
    speakerLabels: { me: translate(language, 'Io'), them: translate(language, 'Interlocutore') },
    ollama: translate(language, 'Ollama locale')
  }
}

const DEFAULT_SETTINGS: Omit<Settings, 'interfaceLanguage' | 'language' | 'speakerLabels'> = {
  captureMic: true,
  captureSystem: true,
  micDeviceId: 'default',
  systemInputDeviceId: '',
  whisperModel: 'small',
  whisperBinaryPath: '',
  whisperThreads: 0,
  providers: [],
  defaultProviderId: '',
  userName: '',
  vocabulary: '',
  template: DEFAULT_TEMPLATE,
  diarization: false,
  expectedSpeakers: 2,
  keepAudio: true,
  echoCancellation: true,
  noiseSuppression: true,
  liveTranscription: false,
  liveWhisperModel: '',
  reuseLiveTranscript: false,
  notesDirectory: '',
  noteNaming: 'title'
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Settings written before providers existed kept a single Ollama in two fields. */
interface LegacySettings {
  ollamaModel?: string
  ollamaBaseUrl?: string
}

export const LOCAL_OLLAMA_ID = 'ollama-locale'

function withProviders(stored: Partial<Settings> & LegacySettings, language: Language): Pick<Settings, 'providers' | 'defaultProviderId'> {
  const providers =
    stored.providers && stored.providers.length > 0
      ? stored.providers
      : [
          {
            id: LOCAL_OLLAMA_ID,
            name: defaultsIn(language).ollama,
            kind: 'ollama' as const,
            baseUrl: stored.ollamaBaseUrl || 'http://127.0.0.1:11434',
            model: stored.ollamaModel ?? '',
            contextLength: 0,
            cliPath: ''
          }
        ]
  const defaultProviderId = providers.some((provider) => provider.id === stored.defaultProviderId)
    ? (stored.defaultProviderId as string)
    : providers[0].id
  return { providers, defaultProviderId }
}

export async function getSettings(): Promise<Settings> {
  const stored = await readJson<Partial<Settings> & LegacySettings>(settingsFile(), {})
  const { ollamaModel: _model, ollamaBaseUrl: _url, ...current } = stored
  // Settings that say nothing come from when the interface was only in Italian.
  const fresh = Object.keys(stored).length === 0
  const interfaceLanguage =
    stored.interfaceLanguage !== undefined ? stored.interfaceLanguage : fresh ? await installerLanguage() : 'it'
  const shown = interfaceLanguage ?? 'en'
  setLanguage(shown)
  const { language, speakerLabels } = defaultsIn(shown)
  return {
    ...DEFAULT_SETTINGS,
    language,
    ...current,
    interfaceLanguage,
    ...withProviders(stored, shown),
    speakerLabels: { ...speakerLabels, ...(stored.speakerLabels ?? {}) }
  }
}

/** What was picked in the Windows installer; null on the systems that cannot ask. */
async function installerLanguage(): Promise<Language | null> {
  const choice = (await readFile(installerLanguageFile(), 'utf8').catch(() => '')).trim()
  return INTERFACE_LANGUAGES.find(({ id }) => id === choice)?.id ?? null
}

/** Values nobody touched follow the interface when its language changes. */
function followLanguage(previous: Settings, next: Settings): Settings {
  const from = previous.interfaceLanguage ?? 'en'
  const to = next.interfaceLanguage ?? 'en'
  if (from === to) return next
  const old = defaultsIn(from)
  const fresh = defaultsIn(to)
  const swap = <T>(value: T, was: T, now: T): T => (value === was ? now : value)
  return {
    ...next,
    // Once in use, the language spoken in the recordings is a choice of its own.
    language: previous.interfaceLanguage === null ? swap(next.language, old.language, fresh.language) : next.language,
    speakerLabels: {
      me: swap(next.speakerLabels.me, old.speakerLabels.me, fresh.speakerLabels.me),
      them: swap(next.speakerLabels.them, old.speakerLabels.them, fresh.speakerLabels.them)
    },
    providers: next.providers.map((provider) =>
      provider.id === LOCAL_OLLAMA_ID ? { ...provider, name: swap(provider.name, old.ollama, fresh.ollama) } : provider
    )
  }
}

export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const previous = await getSettings()
  const next = followLanguage(previous, { ...previous, ...patch })
  setLanguage(next.interfaceLanguage ?? 'en')
  // Mirror the default Ollama into the fields older versions read, so going
  // back to one keeps the summary working.
  const fallback =
    next.providers.find((provider) => provider.id === next.defaultProviderId && provider.kind === 'ollama') ??
    next.providers.find((provider) => provider.kind === 'ollama')
  const legacy: LegacySettings = fallback ? { ollamaBaseUrl: fallback.baseUrl, ollamaModel: fallback.model } : {}
  await writeAtomic(settingsFile(), JSON.stringify({ ...next, ...legacy }, null, 2))
  return next
}

let vault: Vault | null = null

/** The projects on disk, in the folder chosen in the settings. */
export async function getVault(): Promise<Vault> {
  const custom = (await getSettings()).notesDirectory.trim()
  const path = custom ? resolve(custom) : defaultVaultRoot()
  if (vault?.root !== path) vault = new Vault(path, { trash: (item) => shell.trashItem(item) })
  return vault
}

/** Recording id → folder, so synchronous callers (the audio protocol) need no disk read. */
const dirCache = new Map<string, string>()

export async function getLibrary(): Promise<Library> {
  const current = await getVault()
  const [projects, recordings] = await Promise.all([current.projects(), current.recordings()])
  dirCache.clear()
  for (const { item, path } of recordings) dirCache.set(item.id, path)
  return {
    folders: projects.map((project) => project.item),
    notes: recordings.map((recording) => recording.item)
  }
}

/** The folder of a saved recording; a path that does not exist when it is unknown. */
export function noteDirFor(id: string): string {
  return dirCache.get(id) ?? join(root(), 'missing', id)
}

/** Renames every recording's folder by the configured convention. */
export async function reorganizeNotes(): Promise<{ library: Library; moved: number; failed: string[] }> {
  const { noteNaming } = await getSettings()
  const current = await getVault()
  let moved = 0
  const failed: string[] = []
  for (const { item, path } of await current.recordings()) {
    try {
      const next = await current.updateRecording(item.id, noteNaming, {}, undefined, true)
      if (next && next.dir !== path) moved += 1
    } catch (error) {
      logLine('store', `rinomina di "${item.title}" fallita: ${(error as Error).message}`)
      failed.push(item.title)
    }
  }
  return { library: await getLibrary(), moved, failed }
}

export async function createFolder(name: string): Promise<{ library: Library; folderId: string }> {
  const project = await (await getVault()).createProject(name)
  return { library: await getLibrary(), folderId: project.id }
}

export async function renameFolder(id: string, name: string): Promise<Library> {
  await (await getVault()).renameProject(id, name)
  return getLibrary()
}

/** Removes a project; what it held moves among the unfiled items. */
export async function deleteFolder(id: string): Promise<Library> {
  await (await getVault()).removeProject(id)
  return getLibrary()
}

export interface SaveNoteInput {
  title: string
  folderId: string | null
  language: string
  durationMs: number
  summary: string
  segments: Segment[]
  models: { whisper: string; ollama: string; provider?: string }
  /** Names given to the detected remote voices, keyed by voice index. */
  voiceNames?: Record<string, string>
  userNotes?: string
  template?: string
  /** Recording audio to adopt, if the user chose to keep it. */
  audio?: {
    /** A ready-made mix produced during processing; preferred when present. */
    mix?: string
    /** Per-speaker recordings, mixed on the spot if there is no `mix`. */
    channels: string[]
  }
}

export async function saveNote(input: SaveNoteInput): Promise<{ library: Library; note: Note }> {
  const { noteNaming } = await getSettings()
  const meta = await (await getVault()).addRecording(
    {
      id: randomUUID(),
      folderId: input.folderId,
      title: input.title.trim() || t('Senza titolo'),
      language: input.language,
      createdAt: Date.now(),
      durationMs: input.durationMs,
      excerpt: excerptOf(input.summary),
      speakers: [...new Set(input.segments.map((segment) => segment.speaker))],
      models: input.models,
      hasAudio: false,
      voiceNames: input.voiceNames,
      userNotes: input.userNotes,
      template: input.template
    },
    noteNaming,
    async (dir) => {
      await writeFile(join(dir, SUMMARY_FILE), input.summary, 'utf8')
      await writeFile(join(dir, TRANSCRIPT_FILE), JSON.stringify(input.segments, null, 2), 'utf8')

      // One mixed file plays back the conversation as it was heard, and costs a
      // third of the space of keeping both channels plus a mix.
      let hasAudio = false
      const destination = join(dir, 'audio.wav')
      if (input.audio?.mix && existsSync(input.audio.mix)) {
        hasAudio = await copyFile(input.audio.mix, destination).then(
          () => true,
          () => false
        )
      } else if (input.audio && input.audio.channels.length > 0) {
        hasAudio = await mixToMono(input.audio.channels, destination).catch(() => false)
      }
      return { hasAudio, audioFormat: hasAudio ? 'wav' : undefined }
    }
  )
  return { library: await getLibrary(), note: { ...meta, summary: input.summary, segments: input.segments } }
}

/**
 * Converts a note's recording to Opus, freeing roughly nine tenths of its size.
 * Returns null when there is nothing left to convert.
 */
export async function compressNoteAudio(
  id: string
): Promise<{ beforeBytes: number; afterBytes: number } | null> {
  const dir = noteDirFor(id)
  const wav = join(dir, 'audio.wav')
  if (!existsSync(wav)) return null

  const result = await wavToWebm(wav, join(dir, 'audio.webm'))
  logLine(
    'compress',
    `nota ${id}: ${(result.beforeBytes / 1048576).toFixed(1)} MB -> ${(result.afterBytes / 1048576).toFixed(2)} MB`
  )
  await (await getVault()).updateRecording(id, (await getSettings()).noteNaming, { audioFormat: 'webm' })
  return result
}

/** Notes still holding an uncompressed recording. */
export async function notesToCompress(): Promise<string[]> {
  const library = await getLibrary()
  return library.notes
    .filter((note) => note.hasAudio && existsSync(join(noteDirFor(note.id), 'audio.wav')))
    .map((note) => note.id)
}

export async function getNote(id: string): Promise<Note | null> {
  const library = await getLibrary()
  const meta = library.notes.find((note) => note.id === id)
  if (!meta) return null
  const dir = noteDirFor(id)
  const summary = await readFile(join(dir, SUMMARY_FILE), 'utf8').catch(() => '')
  const segments = await readJson<Segment[]>(join(dir, TRANSCRIPT_FILE), [])
  return { ...meta, summary, segments }
}

export async function updateNote(
  id: string,
  patch: {
    title?: string
    folderId?: string | null
    summary?: string
    voiceNames?: Record<string, string>
  }
): Promise<Library> {
  const { summary, ...fields } = patch
  await (await getVault()).updateRecording(
    id,
    (await getSettings()).noteNaming,
    summary === undefined ? fields : { ...fields, excerpt: excerptOf(summary) },
    summary === undefined ? undefined : (dir) => writeAtomic(join(dir, SUMMARY_FILE), summary)
  )
  return getLibrary()
}

/** Moves the recording to the system's bin. */
export async function deleteNote(id: string): Promise<Library> {
  await (await getVault()).deleteRecording(id)
  return getLibrary()
}

export { DEFAULT_SETTINGS }
