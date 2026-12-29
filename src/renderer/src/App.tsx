import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  DownloadProgress,
  Library,
  Note,
  Page,
  ProviderCheck,
  ProviderView,
  ProcessProgress,
  ProcessResult,
  Settings,
  SpeakerId,
  SystemAudioCapability,
  MonitorSource,
  LiveStatus,
  Segment,
  Task,
  TaskPatch,
  Board,
  Workspace,
  WhisperStatus
} from '@shared/types'
import { startCapture, listMicrophones, type CaptureHandle } from './audio/capture'
import { LanguageDialog } from './components/LanguageDialog'
import { ALL_NOTES, Sidebar, UNFILED } from './components/Sidebar'
import { NoteDetail } from './components/LibraryView'
import { ProcessingView } from './components/ProcessingView'
import { RecordView, RecordingView, type Blocker } from './components/RecordView'
import { ResultView } from './components/ResultView'
import {
  SettingsView,
  type DiarizationStatus,
  type StorageReport
} from './components/SettingsView'
import { BoardDialog } from './components/workspace/BoardDialog'
import { PageView } from './components/workspace/PageView'
import { ProjectView, type Filters, type ProjectTab } from './components/workspace/ProjectView'
import { TaskDialog, type TaskDraft } from './components/workspace/TaskDialog'
import { TaskLinker } from './components/workspace/TaskLinker'
import { BackButton } from './components/workspace/ui'
import { DEFAULT_BOARD, columnOfKind } from '@shared/boards'
import { step, visit, type Trail } from '@shared/trail'
import { msg, setLanguage, t } from '@shared/i18n'
import { errorText, timecode } from './format'

/** Screens with a fixed name; the others are called after what they show. */
const SCREEN_NAMES = {
  record: msg('Nuova registrazione'),
  recording: msg('Registrazione in corso'),
  processing: msg('Elaborazione'),
  result: msg('Riassunto pronto'),
  settings: msg('Impostazioni')
}

type Screen = 'record' | 'recording' | 'processing' | 'result' | 'library' | 'note' | 'page' | 'settings'

/** A stopped recording waiting for, or going through, transcription and summary. */
interface ProcessingJob {
  sessionId: string
  language: string
  userNotes: string
  providerId: string
  channels: SpeakerId[]
  /** Set when the run failed; the job then waits for a retry instead of blocking the rest. */
  error?: string
}

interface PullProgress {
  model: string
  status: string
  completed: number
  total: number
  done: boolean
}

/** A screen as it was left, to come back to. */
interface Place {
  screen: Screen
  selection: string
  tab: ProjectTab
  /** The recording or page on show, on those two screens. */
  itemId: string | null
  scroll: number
}

const samePlace = (a: Place, b: Place): boolean =>
  a.screen === b.screen && a.itemId === b.itemId && (a.screen !== 'library' || a.selection === b.selection)

/** Preference order when auto-picking a summariser the user already has. */
const PREFERRED_OLLAMA = ['qwen2.5', 'llama3.1', 'llama3.2', 'gemma2', 'mistral']

export function App(): React.JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [library, setLibrary] = useState<Library>({ folders: [], notes: [] })
  const [workspace, setWorkspace] = useState<Workspace>({ projects: [], tasks: [], pages: [] })
  const [tab, setTab] = useState<ProjectTab>('all')
  const [filters, setFilters] = useState<Filters>({ query: '', person: null })
  const [trail, setTrail] = useState<Trail<Place>>({ back: [], forward: [] })
  const main = useRef<HTMLDivElement>(null)
  /** Where the next screen should be scrolled to: the top, unless coming back. */
  const nextScroll = useRef(0)
  const [openPage, setOpenPage] = useState<Page | null>(null)
  /** The task on show, or the blank one being written. */
  const [taskDialog, setTaskDialog] = useState<{ task: Task | null; initial: TaskDraft } | null>(null)
  /** The board on show in each project that has several. */
  const [boardShown, setBoardShown] = useState<Record<string, string>>({})
  const [boardDialog, setBoardDialog] = useState<{ projectId: string; board: Board | null } | null>(null)
  const [whisper, setWhisper] = useState<WhisperStatus | null>(null)
  const [providers, setProviders] = useState<ProviderView[]>([])
  /** Summary service for the next recording; starts as the default, never saved. */
  const [summaryProviderId, setSummaryProviderId] = useState('')
  const [providerCheck, setProviderCheck] = useState<ProviderCheck | null>(null)
  const [platform, setPlatform] = useState('')
  const [monitors, setMonitors] = useState<MonitorSource[]>([])
  const [liveSegments, setLiveSegments] = useState<Segment[]>([])
  const [liveStatus, setLiveStatus] = useState<LiveStatus | null>(null)
  const [capability, setCapability] = useState<SystemAudioCapability | null>(null)
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([])

  const [screen, setScreen] = useState<Screen>('library')
  const [selection, setSelection] = useState(ALL_NOTES)
  const [openNote, setOpenNote] = useState<Note | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)

  /** True from the moment capture starts until it is stopped or cancelled, whatever screen is shown. */
  const [recording, setRecording] = useState(false)
  const [channels, setChannels] = useState<SpeakerId[]>([])
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [levels, setLevels] = useState({ me: 0, them: 0 })
  /** A channel that produced sound at least once. */
  const [seen, setSeen] = useState({ me: false, them: false })
  /** A channel that is delivering samples at all, silent or not. */
  const [receiving, setReceiving] = useState({ me: false, them: false })
  const [preflight, setPreflight] = useState<{ error: string } | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  /** What the user types while the conversation is happening. */
  const [liveNotes, setLiveNotes] = useState('')
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)

  const [progress, setProgress] = useState<ProcessProgress | null>(null)
  /** Stopped recordings in the order they were stopped; processed one at a time. */
  const [queue, setQueue] = useState<ProcessingJob[]>([])
  const [runningId, setRunningId] = useState<string | null>(null)
  /** Finished summaries not filed yet, oldest first; the first one is shown. */
  const [results, setResults] = useState<ProcessResult[]>([])
  const result = results[0] ?? null
  const [saving, setSaving] = useState(false)

  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({})
  const [pull, setPull] = useState<PullProgress | null>(null)
  const [diarization, setDiarization] = useState<DiarizationStatus | null>(null)
  const [storage, setStorage] = useState<StorageReport | null>(null)
  const [compressProgress, setCompressProgress] = useState<{
    done: number
    total: number
    freed: number
  } | null>(null)
  const [diarizationDownload, setDiarizationDownload] = useState<{
    receivedBytes: number
    totalBytes: number
    done: boolean
    error?: string
  } | null>(null)
  const [busyModel, setBusyModel] = useState<string | null>(null)
  const [systemAudioTest, setSystemAudioTest] = useState<{
    ok: boolean
    peak: number
    error?: string
  } | null>(null)
  const [testing, setTesting] = useState(false)

  const capture = useRef<CaptureHandle | null>(null)
  /** Set once the system-audio path has proven itself in this app session. */
  const systemAudioVerified = useRef(false)
  const startedAt = useRef(0)
  const pausedTotal = useRef(0)
  const pausedAt = useRef<number | null>(null)
  /** The summary service picked for the recording under way. */
  const recordingProvider = useRef('')
  /** Guards against starting the same run twice before state catches up. */
  const inFlight = useRef<string | null>(null)

  const refreshEngines = useCallback(async (): Promise<void> => {
    const [whisperStatus, providerList, info, diarizationStatus] = await Promise.all([
      window.memodillo.whisper.status(),
      window.memodillo.providers.list(),
      window.memodillo.system.info(),
      window.memodillo.diarization.status()
    ])
    setStorage(await window.memodillo.storage.report())
    setWhisper(whisperStatus)
    setProviders(providerList.providers)
    // Keep a per-recording choice while it still exists; otherwise follow the default.
    setSummaryProviderId((current) =>
      providerList.providers.some((provider) => provider.id === current)
        ? current
        : providerList.defaultProviderId
    )
    setProviderCheck(null)
    setPlatform(info.platform)
    setCapability(info.capability)
    setMonitors(info.monitors)
    setDiarization(diarizationStatus)
  }, [])

  // A different output has to prove itself again before the next recording.
  useEffect(() => {
    systemAudioVerified.current = false
  }, [settings?.systemInputDeviceId])

  /** Reads the projects again: the files are the truth, and other apps may edit them. */
  const reload = useCallback(async (): Promise<void> => {
    const [nextLibrary, nextWorkspace] = await Promise.all([
      window.memodillo.library.load(),
      window.memodillo.workspace.load()
    ])
    setLibrary(nextLibrary)
    setWorkspace(nextWorkspace)
  }, [])

  const showError = useCallback((error: unknown): void => {
    setFatal(errorText(error))
  }, [])

  useEffect(() => {
    const onFocus = (): void => void reload().catch(showError)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload, showError])

  /** The screen on show, as of the last render. */
  const position = useRef<Place | null>(null)
  const travelRef = useRef<(direction: 'back' | 'forward') => void>(() => undefined)

  /** Moves to another screen, remembering this one. */
  const go = useCallback((change: () => void): void => {
    const from = position.current
    if (from) {
      const left = { ...from, scroll: main.current?.scrollTop ?? 0 }
      setTrail((previous) => visit(previous, left, samePlace))
    }
    nextScroll.current = 0
    change()
  }, [])

  // Alt+arrow (with Command on a Mac) and the side buttons of a mouse.
  const dialogOpen = taskDialog !== null || boardDialog !== null
  useEffect(() => {
    if (dialogOpen) return undefined
    const mac = /Mac/.test(navigator.platform)
    const onKey = (event: KeyboardEvent): void => {
      if (!event.altKey || event.metaKey !== mac || event.ctrlKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      event.stopPropagation()
      travelRef.current(event.key === 'ArrowLeft' ? 'back' : 'forward')
    }
    const onMouse = (event: MouseEvent): void => {
      if (event.button !== 3 && event.button !== 4) return
      event.preventDefault()
      travelRef.current(event.button === 3 ? 'back' : 'forward')
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mouseup', onMouse)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mouseup', onMouse)
    }
  }, [dialogOpen])

  // A new screen starts from its top; one returned to, from where it was left.
  const shown = [screen, selection, openNote?.id, openPage?.id, screen === 'result' && result?.sessionId].join('|')
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = nextScroll.current
    nextScroll.current = 0
  }, [shown])

  // Initial load.
  useEffect(() => {
    void (async () => {
      setSettings(await window.memodillo.settings.get())
      await reload().catch(showError)
      // A summary left unfiled last time is restored rather than lost.
      setResults(await window.memodillo.draft.list())
      await refreshEngines()
      setMicrophones(await listMicrophones().catch(() => []))
    })()
  }, [refreshEngines, reload, showError])

  // Main-process events.
  useEffect(() => {
    const offLevel = window.memodillo.recorder.onLevel(({ stream, level }) => {
      setLevels((previous) => ({ ...previous, [stream]: level }))
      setReceiving((previous) => (previous[stream] ? previous : { ...previous, [stream]: true }))
      if (level > 0.002) setSeen((previous) => ({ ...previous, [stream]: true }))
    })
    const offWarning = window.memodillo.recorder.onWarning((message) => {
      setWarnings((previous) => (previous.includes(message) ? previous : [...previous, message]))
    })
    const offLiveSegments = window.memodillo.live.onSegments((segments) =>
      setLiveSegments((previous) => [...previous, ...segments].sort((a, b) => a.from - b.from))
    )
    const offLiveStatus = window.memodillo.live.onStatus(setLiveStatus)
    const offProgress = window.memodillo.process.onProgress(setProgress)
    const offDownload = window.memodillo.whisper.onDownload((payload) => {
      setDownloads((previous) => ({ ...previous, [payload.name]: payload }))
    })
    const offPull = window.memodillo.ollama.onPull(setPull)
    const offDiarization = window.memodillo.diarization.onDownload(setDiarizationDownload)
    const offCompress = window.memodillo.storage.onCompress(setCompressProgress)
    return () => {
      offLiveSegments()
      offLiveStatus()
      offCompress()
      offDiarization()
      offLevel()
      offWarning()
      offProgress()
      offDownload()
      offPull()
    }
  }, [])

  // Recording clock, plus a decay so the meters fall back when audio stops.
  useEffect(() => {
    if (!recording) return undefined
    const timer = setInterval(() => {
      const held = pausedAt.current !== null ? Date.now() - pausedAt.current : 0
      setElapsed(Date.now() - startedAt.current - pausedTotal.current - held)
      setLevels((previous) => ({ me: previous.me * 0.6, them: previous.them * 0.6 }))
    }, 120)
    return () => clearInterval(timer)
  }, [recording])

  // Set while rendering, so everything below already reads in the right one.
  const language = settings?.interfaceLanguage ?? 'en'
  setLanguage(language)
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const patch = useCallback(async (changes: Partial<Settings>): Promise<void> => {
    setSettings((previous) => (previous ? { ...previous, ...changes } : previous))
    const saved = await window.memodillo.settings.set(changes)
    setSettings(saved)
  }, [])

  // Fill in sensible model choices once we know what is installed.
  useEffect(() => {
    if (!settings || !whisper) return
    const installed = whisper.models.filter((model) => model.installed).map((model) => model.name)
    const changes: Partial<Settings> = {}
    if (installed.length > 0 && !installed.includes(settings.whisperModel)) {
      changes.whisperModel = installed.includes('small') ? 'small' : installed[0]
    }
    if (Object.keys(changes).length > 0) void patch(changes)
  }, [settings, whisper, patch])

  const summaryProvider = providers.find((provider) => provider.id === summaryProviderId) ?? null

  // Is the service chosen for the next recording usable? Re-asked when it changes.
  useEffect(() => {
    if (!summaryProviderId) return
    let current = true
    void window.memodillo.providers.check(summaryProviderId).then((result) => {
      if (current) setProviderCheck(result)
    })
    return () => {
      current = false
    }
  }, [summaryProviderId, providers])

  // An Ollama with models but none chosen: pick a sensible one, as before providers.
  useEffect(() => {
    if (!summaryProvider || summaryProvider.kind !== 'ollama' || summaryProvider.model) return
    const names = providerCheck?.models ?? []
    if (names.length === 0) return
    const preferred = PREFERRED_OLLAMA.map((prefix) =>
      names.find((name) => name.startsWith(prefix) && !/:cloud$/.test(name))
    ).find(Boolean)
    const { hasApiKey: _key, remote: _remote, destination: _destination, ...config } = summaryProvider
    void window.memodillo.providers
      .save({ ...config, model: preferred ?? names[0] })
      .then(() => refreshEngines())
  }, [summaryProvider, providerCheck, refreshEngines])

  const blockers = useMemo<Blocker[]>(() => {
    if (!settings) return []
    const found: Blocker[] = []
    const installed = whisper?.models.filter((model) => model.installed) ?? []

    if (whisper && !whisper.available) {
      found.push({
        title: t('Motore di trascrizione mancante'),
        text:
          platform === 'darwin'
            ? t('Installa whisper.cpp con "brew install whisper-cpp", poi ricontrolla dalle impostazioni.')
            : platform === 'linux'
              ? t('Installa whisper.cpp dal gestore di pacchetti (deve fornire whisper-cli) oppure indicane il percorso nelle impostazioni.')
              : t('Indica il percorso di whisper-cli.exe nelle impostazioni.'),
        action: { label: t('Impostazioni'), run: () => go(() => setScreen('settings')) }
      })
    } else if (whisper && installed.length === 0) {
      found.push({
        title: t('Nessun modello di trascrizione'),
        text: t("Scarica almeno un modello whisper (Small è il compromesso consigliato per l'italiano)."),
        action: { label: t('Scarica'), run: () => go(() => setScreen('settings')) }
      })
    }

    if (summaryProvider && providerCheck && !providerCheck.ok) {
      found.push({
        title: t('Il riassunto con "{name}" non è disponibile', { name: summaryProvider.name }),
        text: t('{detail} Scegli un altro servizio qui sotto o sistemalo nelle impostazioni.', { detail: providerCheck.detail }),
        action: providerCheck.canStart
          ? {
              label: t('Avvia Ollama'),
              run: () => {
                void window.memodillo.ollama
                  .start(summaryProvider.baseUrl)
                  .then(() => refreshEngines())
              }
            }
          : { label: t('Impostazioni'), run: () => go(() => setScreen('settings')) }
      })
    }

    if (
      settings.captureSystem &&
      capability?.mode === 'macos-screencapturekit' &&
      capability.permission === 'denied'
    ) {
      found.push({
        title: t("Permesso per l'audio di sistema negato"),
        text: t("Attiva Memodillo in Privacy e sicurezza → Registrazione schermo e audio di sistema, poi riavvia l'app."),
        action: {
          label: t('Apri impostazioni'),
          run: () => void window.memodillo.system.openScreenRecordingSettings()
        }
      })
    }

    return found
  }, [settings, whisper, summaryProvider, providerCheck, capability, platform, refreshEngines, language])

  const handleStart = async (): Promise<void> => {
    if (!settings) return
    setStarting(true)
    setWarnings([])
    setLiveNotes('')
    setLiveSegments([])
    setLiveStatus(null)
    setLevels({ me: 0, them: 0 })
    setSeen({ me: false, them: false })
    setReceiving({ me: false, them: false })
    setSystemAudioTest(null)
    setPreflight(null)
    try {
      // Prove the system-audio path delivers samples before committing to a
      // recording: otherwise a dead channel only surfaces once it is too late.
      const probesSystemAudio =
        platform === 'darwin' ||
        (capability?.mode === 'linux-pulse-monitor' && capability.available)
      if (settings.captureSystem && probesSystemAudio && !systemAudioVerified.current) {
        const probe = await window.memodillo.system.testSystemAudio()
        if (!probe.ok || probe.bytes === 0) {
          setPreflight({
            error:
              probe.error ??
              t("Il canale dell'audio di sistema non ha ricevuto alcun dato dal sistema.")
          })
          setStarting(false)
          return
        }
        systemAudioVerified.current = true
      }

      const outcome = await window.memodillo.recorder.start({
        language: settings.language,
        captureMic: settings.captureMic,
        captureSystem: settings.captureSystem
      })

      const handle = await startCapture({
        captureMic: settings.captureMic,
        captureSystemInRenderer: settings.captureSystem && !outcome.systemAudioHandledInMain,
        micDeviceId: settings.micDeviceId,
        echoCancellation: settings.echoCancellation,
        noiseSuppression: settings.noiseSuppression,
        onLevel: (stream, level) => {
          setLevels((previous) => ({ ...previous, [stream]: level }))
          setReceiving((previous) => (previous[stream] ? previous : { ...previous, [stream]: true }))
          if (level > 0.002) setSeen((previous) => ({ ...previous, [stream]: true }))
        },
        onWarning: (message) =>
          setWarnings((previous) => (previous.includes(message) ? previous : [...previous, message]))
      })

      capture.current = handle
      recordingProvider.current = summaryProviderId
      setRecording(true)
      setChannels([
        ...(settings.captureMic ? (['me'] as SpeakerId[]) : []),
        ...(settings.captureSystem ? (['them'] as SpeakerId[]) : [])
      ])
      startedAt.current = Date.now()
      pausedTotal.current = 0
      pausedAt.current = null
      setElapsed(0)
      setPaused(false)
      setScreen('recording')
      // Device labels only become readable once a stream has been granted.
      setMicrophones(await listMicrophones().catch(() => []))
    } catch (error) {
      await window.memodillo.recorder.cancel().catch(() => undefined)
      setFatal(error instanceof Error ? error.message : String(error))
    } finally {
      setStarting(false)
    }
  }

  // Runs the queue one recording at a time; a new recording can start meanwhile.
  useEffect(() => {
    if (!settings || runningId || inFlight.current) return
    const job = queue.find((candidate) => !candidate.error)
    if (!job) return
    inFlight.current = job.sessionId
    setRunningId(job.sessionId)
    setProgress(null)
    window.memodillo.process
      .run({
        sessionId: job.sessionId,
        language: job.language,
        whisperModel: settings.whisperModel,
        providerId: job.providerId,
        userNotes: job.userNotes,
        template: settings.template
      })
      .then((outcome) => {
        setResults((previous) => [
          ...previous.filter((item) => item.sessionId !== outcome.sessionId),
          outcome
        ])
        setQueue((previous) => previous.filter((item) => item.sessionId !== job.sessionId))
        // Only someone watching the progress is taken to the result.
        setScreen((current) => (current === 'processing' ? 'result' : current))
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        // A cancelled job has already left the queue, so this changes nothing for it.
        setQueue((previous) =>
          previous.map((item) => (item.sessionId === job.sessionId ? { ...item, error: message } : item))
        )
      })
      .finally(() => {
        inFlight.current = null
        setRunningId(null)
      })
  }, [settings, queue, runningId])

  const handleStop = async (): Promise<void> => {
    if (!settings) return
    setStopping(true)
    try {
      await capture.current?.stop()
      capture.current = null
      const stopped = await window.memodillo.recorder.stop()
      setQueue((previous) => [
        ...previous,
        {
          sessionId: stopped.sessionId,
          language: settings.language,
          userNotes: liveNotes,
          providerId: recordingProvider.current,
          channels
        }
      ])
      setScreen('processing')
      // The choice was for that recording only: the next one starts from the default.
      void window.memodillo.providers.list().then((list) => setSummaryProviderId(list.defaultProviderId))
    } catch (error) {
      setFatal(error instanceof Error ? error.message : String(error))
      setScreen('record')
    } finally {
      setRecording(false)
      setStopping(false)
    }
  }

  const handleCancelRecording = async (): Promise<void> => {
    await capture.current?.stop().catch(() => undefined)
    capture.current = null
    await window.memodillo.recorder.cancel().catch(() => undefined)
    setRecording(false)
    setScreen('record')
  }

  const handlePause = (): void => {
    pausedAt.current = Date.now()
    setPaused(true)
    void window.memodillo.recorder.pause()
  }

  const handleResume = (): void => {
    if (pausedAt.current !== null) pausedTotal.current += Date.now() - pausedAt.current
    pausedAt.current = null
    setPaused(false)
    void window.memodillo.recorder.resume()
  }

  const deleteFolder = async (id: string, name: string): Promise<void> => {
    const confirmed = await window.memodillo.ui.confirm({
      title: t('Elimina progetto'),
      message: t('Eliminare il progetto "{name}"?', { name }),
      detail:
        t('Task, appunti e registrazioni non vengono eliminati: passano in "Senza progetto". Altri file messi a mano nella cartella finiscono nel Cestino.'),
      confirmLabel: t('Elimina progetto')
    })
    if (!confirmed) return
    try {
      await window.memodillo.library.deleteFolder(id)
    } catch (error) {
      showError(error)
    }
    await reload()
    // Showing a folder that no longer exists would leave an empty list.
    setSelection((current) => (current === id ? ALL_NOTES : current))
  }

  const createFolder = async (name: string): Promise<string> => {
    const { folderId } = await window.memodillo.library.createFolder(name)
    await reload()
    return folderId
  }

  const changeTask = async (id: string, changes: TaskPatch): Promise<void> => {
    try {
      const saved = await window.memodillo.tasks.update(id, changes)
      setWorkspace((previous) => ({
        ...previous,
        tasks: previous.tasks.map((task) => (task.id === id ? saved : task))
      }))
    } catch (error) {
      showError(error)
      await reload()
    }
  }

  const addTask = async (fields: Partial<Task> & { title: string }): Promise<void> => {
    try {
      const saved = await window.memodillo.tasks.create(fields)
      setWorkspace((previous) => ({ ...previous, tasks: [...previous.tasks, saved] }))
    } catch (error) {
      showError(error)
    }
  }

  /** Where new things go: the project on show, if it is one. */
  const currentProject = selection === ALL_NOTES || selection === UNFILED ? null : selection

  const editTask = (task: Task): void => setTaskDialog({ task, initial: task })
  const newTask = (place: Pick<TaskPatch, 'status' | 'boardId' | 'columnId'>): void => {
    const boards = workspace.projects.find((project) => project.id === currentProject)?.boards ?? [DEFAULT_BOARD]
    const board = boards.find((candidate) => candidate.id === place.boardId) ?? boards[0]
    const column =
      board.columns.find((candidate) => candidate.id === place.columnId) ?? columnOfKind(board, place.status ?? 'todo')
    setTaskDialog({
      task: null,
      initial: {
        title: '',
        projectId: currentProject,
        status: column.kind,
        boardId: board.id,
        columnId: column.id,
        people: [],
        link: '',
        note: '',
        recordings: [],
        pages: []
      }
    })
  }

  const deleteBoard = async (projectId: string, board: Board): Promise<void> => {
    const rest = workspace.projects.find((project) => project.id === projectId)?.boards.filter((other) => other.id !== board.id)
    const count = workspace.tasks.filter((task) => task.projectId === projectId && task.boardId === board.id).length
    const confirmed = await window.memodillo.ui.confirm({
      title: t('Elimina board'),
      message: t('Eliminare la board "{name}"?', { name: board.name }),
      detail:
        count === 0
          ? t('Non contiene task.')
          : t('Nessun task viene eliminato: {v1} in "{name}", nelle colonne dello stesso tipo.', { v1: count === 1 ? t('quello che contiene passa') : t('i {count} che contiene passano', { count }), name: rest?.[0]?.name }),
      confirmLabel: t('Elimina board')
    })
    if (!confirmed) return
    await window.memodillo.boards.remove(projectId, board.id)
    setBoardDialog(null)
    await reload()
  }

  const openPageById = async (id: string): Promise<void> => {
    const page = await window.memodillo.pages.get(id)
    if (page) {
      go(() => {
        setOpenPage(page)
        setScreen('page')
      })
    } else {
      await reload()
    }
  }

  const createPage = async (): Promise<void> => {
    try {
      const page = await window.memodillo.pages.create({ title: t('Senza titolo'), projectId: currentProject })
      await reload()
      go(() => {
        setOpenPage(page)
        setScreen('page')
      })
    } catch (error) {
      showError(error)
    }
  }

  const pageSaved = useCallback((page: Page): void => {
    setOpenPage((previous) => (previous?.id === page.id ? page : previous))
    const { body: _body, ...meta } = page
    setWorkspace((previous) => ({
      ...previous,
      pages: previous.pages.map((item) => (item.id === page.id ? meta : item))
    }))
  }, [])

  /** Links between tasks and a recording or page, read from and written on the task. */
  const linkerFor = (field: 'recordings' | 'pages', id: string, projectId: string | null) => ({
    onLink: (taskId: string): void => {
      const task = workspace.tasks.find((candidate) => candidate.id === taskId)
      if (task) void changeTask(taskId, { [field]: [...task[field], id] })
    },
    onUnlink: (taskId: string): void => {
      const task = workspace.tasks.find((candidate) => candidate.id === taskId)
      if (task) void changeTask(taskId, { [field]: task[field].filter((other) => other !== id) })
    },
    onCreate: (title: string): void => void addTask({ title, projectId, [field]: [id] })
  })

  const handleSave = async (input: {
    title: string
    folderId: string | null
    summary: string
    voiceNames: Record<string, string>
    taskIds: string[]
    newTasks: string[]
  }): Promise<void> => {
    if (!result) return
    setSaving(true)
    try {
      const { note } = await window.memodillo.notes.save({
        sessionId: result.sessionId,
        title: input.title,
        folderId: input.folderId,
        language: result.language,
        durationMs: result.durationMs,
        summary: input.summary,
        segments: result.segments,
        models: result.models,
        voiceNames: input.voiceNames,
        userNotes: result.userNotes,
        template: result.template
      })
      // Safe on disk from here on: a link that fails must not offer to save it twice.
      setResults((previous) => previous.filter((item) => item.sessionId !== result.sessionId))
      for (const id of input.taskIds) {
        const task = workspace.tasks.find((candidate) => candidate.id === id)
        if (task) await changeTask(id, { recordings: [...task.recordings, note.id] })
      }
      for (const title of input.newTasks) {
        await addTask({ title, projectId: input.folderId, recordings: [note.id] })
      }
      await reload()
      setOpenNote(note)
      setSelection(input.folderId ?? UNFILED)
      setScreen('note')
    } catch (error) {
      setFatal(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const exportMarkdown = async (
    title: string,
    summary: string,
    segments: ProcessResult['segments'],
    withTranscript: boolean
  ): Promise<void> => {
    const transcript = withTranscript
      ? segments
          .map(
            (segment) =>
              `**${timecode(segment.from)} ${settings?.speakerLabels[segment.speaker] ?? segment.speaker}:** ${segment.text}`
          )
          .join('\n\n')
      : undefined
    await window.memodillo.notes.export({ title, summary, transcript })
  }

  const openNoteById = async (id: string): Promise<void> => {
    const note = await window.memodillo.notes.get(id)
    if (note) {
      go(() => {
        setOpenNote(note)
        setScreen('note')
      })
    }
  }

  if (!settings) {
    return (
      <div className="app" style={{ gridTemplateColumns: '1fr' }}>
        <div className="empty" style={{ alignSelf: 'center' }}>
          …
        </div>
      </div>
    )
  }

  // The recording and the processing go on whatever is shown; these screens
  // only fall back when what they display no longer exists.
  const shownJob =
    queue.find((job) => job.error) ?? queue.find((job) => job.sessionId === runningId) ?? queue[0] ?? null
  const view: Screen = (() => {
    if (screen === 'record' || screen === 'recording') return recording ? 'recording' : 'record'
    if (screen === 'processing' && !shownJob) return result ? 'result' : 'record'
    if (screen === 'result' && !result) return 'record'
    return screen
  })()

  const here: Place = {
    screen: view,
    selection,
    tab,
    itemId: view === 'note' ? (openNote?.id ?? null) : view === 'page' ? (openPage?.id ?? null) : null,
    scroll: 0
  }
  position.current = here

  const exists = (place: Place): boolean => {
    if (place.screen === 'note') return library.notes.some((note) => note.id === place.itemId)
    if (place.screen === 'page') return workspace.pages.some((page) => page.id === place.itemId)
    if (place.screen === 'result') return result !== null
    if (place.screen === 'processing') return queue.length > 0
    if (place.screen === 'recording') return recording
    if (place.screen === 'record') return !recording
    return place.screen === 'settings' || isProject(place.selection)
  }
  const isProject = (id: string): boolean =>
    id === ALL_NOTES || id === UNFILED || workspace.projects.some((project) => project.id === id)

  const nameOf = (place: Place): string => {
    if (place.screen === 'note') return library.notes.find((note) => note.id === place.itemId)?.title ?? ''
    if (place.screen === 'page') return workspace.pages.find((page) => page.id === place.itemId)?.title ?? ''
    if (place.screen === 'library') {
      if (place.selection === ALL_NOTES) return t('Tutti i progetti')
      return workspace.projects.find((project) => project.id === place.selection)?.name ?? t('Senza progetto')
    }
    return t(SCREEN_NAMES[place.screen])
  }

  const home: Place = { screen: 'library', selection: ALL_NOTES, tab, itemId: null, scroll: 0 }
  /** Every screen but the lists always has a way out, even with nothing behind. */
  const destination = (direction: 'back' | 'forward', keep = true): { trail: Trail<Place>; place: Place | null } => {
    const from = { ...here, scroll: main.current?.scrollTop ?? 0 }
    const next = step(trail, direction, from, { same: samePlace, exists, keep })
    return next.place || direction === 'forward' || view === 'library' ? next : { ...next, place: home }
  }

  const travel = (direction: 'back' | 'forward', { keep = true } = {}): void => {
    const { trail: nextTrail, place } = destination(direction, keep)
    if (!place) return
    void (async () => {
      const note = place.screen === 'note' ? await window.memodillo.notes.get(place.itemId as string) : null
      const page = place.screen === 'page' ? await window.memodillo.pages.get(place.itemId as string) : null
      setTrail(nextTrail)
      if ((place.screen === 'note' && !note) || (place.screen === 'page' && !page)) {
        await reload()
        return
      }
      nextScroll.current = place.scroll
      if (note) setOpenNote(note)
      if (page) setOpenPage(page)
      setSelection(isProject(place.selection) ? place.selection : ALL_NOTES)
      setTab(place.tab)
      setScreen(place.screen)
    })().catch(showError)
  }
  travelRef.current = travel

  const showProject = (id: string): void =>
    go(() => {
      setSelection(id)
      setScreen('library')
    })

  const backTo = view === 'library' ? null : destination('back').place
  const backButton = backTo && <BackButton to={nameOf(backTo)} onClick={() => travel('back')} />

  const dropJob = (id: string): void => {
    setQueue((previous) => previous.filter((job) => job.sessionId !== id))
  }

  return (
    <div className="app">
      <Sidebar
        library={library}
        workspace={workspace}
        selection={selection}
        whisper={whisper}
        summary={
          summaryProvider
            ? { name: summaryProvider.name, ok: providerCheck?.ok ?? null, remote: summaryProvider.remote }
            : null
        }
        recording={recording ? { elapsedMs: elapsed, paused, current: view === 'recording' } : null}
        onResumeRecording={() => go(() => setScreen('recording'))}
        processing={
          queue.length > 0 && view !== 'processing'
            ? { count: queue.length, failed: queue.some((job) => job.error) }
            : null
        }
        onResumeProcessing={() => go(() => setScreen('processing'))}
        pendingResults={view === 'result' ? 0 : results.length}
        onResumeResult={() => go(() => setScreen('result'))}
        onSelect={showProject}
        onNewRecording={() => go(() => setScreen('record'))}
        onOpenSettings={() => go(() => setScreen('settings'))}
        onCreateFolder={(name) => void createFolder(name).then(showProject, showError)}
        onRenameFolder={(id, name) => {
          void window.memodillo.library.renameFolder(id, name).catch(showError).then(reload)
        }}
        onDeleteFolder={(id, name) => void deleteFolder(id, name)}
      />

      <div className="main" ref={main}>
        <div className="main__drag" />
        <div className={`main__body${view === 'library' ? ' main__body--full' : view === 'note' || view === 'result' ? ' main__body--wide' : ''}`}>
          {view !== 'library' && view !== 'page' && <div className="mb-3 -ml-3">{backButton}</div>}

          {fatal && (
            <div className="banner banner--error">
              <div className="banner__body">
                <div className="banner__title">{t('Qualcosa è andato storto')}</div>
                <div className="banner__text">{fatal}</div>
              </div>
              <button type="button" className="btn btn--ghost" onClick={() => setFatal(null)}>
                {t('Chiudi')}
              </button>
            </div>
          )}

          {view === 'record' && (
            <RecordView
              settings={settings}
              onPatch={(changes) => void patch(changes)}
              whisper={whisper}
              providers={providers}
              summaryProviderId={summaryProviderId}
              onSummaryProvider={setSummaryProviderId}
              capability={capability}
              microphones={microphones}
              monitors={monitors}
              blockers={blockers}
              starting={starting}
              testing={testing}
              preflight={preflight}
              onDismissPreflight={() => setPreflight(null)}
              onRecordMicOnly={() => {
                setPreflight(null)
                void patch({ captureSystem: false })
              }}
              onOpenScreenSettings={() =>
                void window.memodillo.system.openScreenRecordingSettings()
              }
              onRestart={() => void window.memodillo.system.restart()}
              systemAudioTest={systemAudioTest}
              onTestSystemAudio={() => {
                setTesting(true)
                void window.memodillo.system
                  .testSystemAudio()
                  .then(setSystemAudioTest)
                  .finally(() => {
                    setTesting(false)
                    void refreshEngines()
                  })
              }}
              onStart={() => void handleStart()}
            />
          )}

          {view === 'recording' && (
            <RecordingView
              elapsedMs={elapsed}
              levels={levels}
              seen={seen}
              receiving={receiving}
              onOpenScreenSettings={() =>
                void window.memodillo.system.openScreenRecordingSettings()
              }
              paused={paused}
              captureMic={settings.captureMic}
              captureSystem={settings.captureSystem}
              labels={settings.speakerLabels}
              warnings={warnings}
              notes={liveNotes}
              onNotesChange={setLiveNotes}
              liveEnabled={settings.liveTranscription}
              liveSegments={liveSegments}
              liveStatus={liveStatus}
              stopping={stopping}
              onPause={handlePause}
              onResume={handleResume}
              onStop={() => void handleStop()}
              onCancel={() => void handleCancelRecording()}
            />
          )}

          {view === 'processing' && shownJob && (
            <ProcessingView
              progress={progress?.sessionId === shownJob.sessionId ? progress : null}
              channels={shownJob.channels}
              labels={settings.speakerLabels}
              diarizing={settings.diarization && shownJob.channels.includes('them')}
              error={shownJob.error ?? null}
              onCancel={() => {
                if (shownJob.sessionId === runningId) void window.memodillo.process.cancel()
                dropJob(shownJob.sessionId)
                setScreen('record')
              }}
              onRetry={() => {
                setQueue((previous) =>
                  previous.map((job) =>
                    job.sessionId === shownJob.sessionId ? { ...job, error: undefined } : job
                  )
                )
              }}
              onBack={() => {
                dropJob(shownJob.sessionId)
                setScreen('record')
              }}
            />
          )}

          {result && (
            <div key={result.sessionId} hidden={view !== 'result'}>
            <ResultView
              visible={view === 'result'}
              result={result}
              folders={library.folders}
              tasks={workspace.tasks}
              defaultProjectId={currentProject}
              labels={settings.speakerLabels}
              saving={saving}
              audioUrl={
                settings.keepAudio ? `memodillo-audio://session/${result.sessionId}` : null
              }
              onSave={(input) => void handleSave(input)}
              onCreateFolder={createFolder}
              onExport={(title, summary) =>
                void exportMarkdown(title, summary, result.segments, false)
              }
              onDiscard={() => {
                void window.memodillo.ui
                  .confirm({
                    title: t('Scarta riassunto'),
                    message: t('Scartare questo riassunto?'),
                    detail:
                      t('Il testo e la registrazione verranno eliminati definitivamente. Trascrizione e riassunto andrebbero rifatti da capo.'),
                    confirmLabel: t('Scarta')
                  })
                  .then((confirmed) => {
                    if (!confirmed) return
                    void window.memodillo.draft.clear(result.sessionId)
                    setResults((previous) => previous.filter((item) => item.sessionId !== result.sessionId))
                    // Another unfiled summary, if any, is shown next.
                    if (results.length <= 1) setScreen('record')
                  })
              }}
            />
            </div>
          )}

          {view === 'library' && (
            <ProjectView
              library={library}
              workspace={workspace}
              selection={selection}
              tab={tab}
              onTab={setTab}
              filters={filters}
              onFilter={(change) => setFilters((previous) => ({ ...previous, ...change }))}
              boardId={boardShown[selection]}
              onBoard={(id) => setBoardShown((previous) => ({ ...previous, [selection]: id }))}
              onEditBoard={(board) => currentProject && setBoardDialog({ projectId: currentProject, board })}
              onOpenTask={editTask}
              onOpenPage={(id) => void openPageById(id)}
              onOpenRecording={(id) => void openNoteById(id)}
              onMoveTask={(id, to) => void changeTask(id, to)}
              onNewTask={newTask}
              onNewPage={() => void createPage()}
              onNewRecording={() => go(() => setScreen('record'))}
              onImported={() => {
                void reload()
                void window.memodillo.settings.get().then(setSettings).then(refreshEngines)
              }}
            />
          )}

          {view === 'page' && openPage && (
            <PageView
              key={openPage.id}
              page={openPage}
              projects={workspace.projects}
              tasks={workspace.tasks}
              onSaved={pageSaved}
              onError={showError}
              back={backButton}
              onDelete={() => {
                void window.memodillo.ui
                  .confirm({
                    title: t('Elimina pagina'),
                    message: t('Spostare "{title}" nel Cestino?', { title: openPage.title }),
                    confirmLabel: t('Sposta nel Cestino')
                  })
                  .then(async (confirmed) => {
                    if (!confirmed) return
                    await window.memodillo.pages.remove(openPage.id)
                    travel('back', { keep: false })
                    await reload()
                  })
                  .catch(showError)
              }}
              {...linkerFor('pages', openPage.id, openPage.projectId)}
              onCreateTask={linkerFor('pages', openPage.id, openPage.projectId).onCreate}
              onOpenTask={editTask}
            />
          )}

          {view === 'note' && openNote && (
            <NoteDetail
              key={openNote.id}
              note={openNote}
              folders={library.folders}
              labels={settings.speakerLabels}
              linker={
                <TaskLinker
                  tasks={workspace.tasks}
                  linked={workspace.tasks.filter((task) => task.recordings.includes(openNote.id)).map((task) => task.id)}
                  projectId={openNote.folderId}
                  onOpen={editTask}
                  {...linkerFor('recordings', openNote.id, openNote.folderId)}
                />
              }
              onUpdate={(changes) => {
                void window.memodillo.notes.update(openNote.id, changes).then((next) => {
                  setLibrary(next)
                  setOpenNote((previous) =>
                    previous?.id === openNote.id
                      ? { ...previous, ...changes, summary: changes.summary ?? previous.summary }
                      : previous
                  )
                })
              }}
              onDelete={() => {
                void window.memodillo.notes.remove(openNote.id).then((next) => {
                  setLibrary(next)
                  travel('back', { keep: false })
                })
              }}
              onExport={(withTranscript) =>
                void exportMarkdown(
                  openNote.title,
                  openNote.summary,
                  openNote.segments,
                  withTranscript
                )
              }
              onReveal={() => void window.memodillo.notes.reveal(openNote.id)}
            />
          )}

          {view === 'settings' && (
            <SettingsView
              settings={settings}
              onPatch={(changes) => void patch(changes)}
              whisper={whisper}
              capability={capability}
              platform={platform}
              downloads={downloads}
              pull={pull}
              diarization={diarization}
              storage={storage}
              compressProgress={compressProgress}
              onCompressAudio={() => {
                void window.memodillo.storage
                  .compress()
                  .then(() => window.memodillo.storage.report().then(setStorage))
                  .catch((error: Error) => setFatal(error.message))
              }}
              onCleanSessions={() => {
                void window.memodillo.storage
                  .cleanSessions()
                  .then(() => window.memodillo.storage.report().then(setStorage))
              }}
              diarizationDownload={diarizationDownload}
              onDownloadDiarization={() => {
                setDiarizationDownload({ receivedBytes: 0, totalBytes: 0, done: false })
                void window.memodillo.diarization
                  .download()
                  .then((status) => {
                    setDiarization(status)
                    // Downloading them is a clear sign the feature is wanted.
                    if (status.modelsInstalled) void patch({ diarization: true })
                  })
                  .catch((error: Error) => setFatal(error.message))
              }}
              onDeleteDiarization={() => {
                void window.memodillo.diarization.remove().then((status) => {
                  setDiarization(status)
                  setDiarizationDownload(null)
                  void patch({ diarization: false })
                })
              }}
              busyModel={busyModel}
              onDownloadModel={(name) => {
                setBusyModel(name)
                void window.memodillo.whisper
                  .download(name)
                  .then(setWhisper)
                  .catch((error: Error) => setFatal(error.message))
                  .finally(() => setBusyModel(null))
              }}
              onDeleteModel={(name) => {
                void window.memodillo.whisper.deleteModel(name).then(setWhisper)
              }}
              onProvidersChanged={() => void refreshEngines()}
              onRefresh={() => void refreshEngines()}
              onOpenScreenSettings={() =>
                void window.memodillo.system.openScreenRecordingSettings()
              }
              onOpenMicSettings={() => void window.memodillo.system.openMicrophoneSettings()}
              onOpenLog={() => void window.memodillo.system.openLog()}
              onRestart={() => void window.memodillo.system.restart()}
              onImported={() => {
                void reload()
                void window.memodillo.settings.get().then(setSettings).then(refreshEngines)
              }}
            />
          )}
        </div>
      </div>

      {boardDialog && (
        <BoardDialog
          key={boardDialog.board?.id ?? 'new'}
          board={boardDialog.board}
          others={(workspace.projects.find((project) => project.id === boardDialog.projectId)?.boards ?? []).filter(
            (board) => board.id !== boardDialog.board?.id
          )}
          tasks={workspace.tasks.filter(
            (task) => task.projectId === boardDialog.projectId && task.boardId === boardDialog.board?.id
          )}
          onSave={async (board, moves) => {
            await window.memodillo.boards.save(boardDialog.projectId, board, moves)
            await reload()
            setBoardShown((previous) => ({ ...previous, [boardDialog.projectId]: board.id }))
            setBoardDialog(null)
          }}
          onDelete={
            boardDialog.board &&
            (workspace.projects.find((project) => project.id === boardDialog.projectId)?.boards.length ?? 0) > 1
              ? () => void deleteBoard(boardDialog.projectId, boardDialog.board as Board).catch(showError)
              : undefined
          }
          onClose={() => setBoardDialog(null)}
        />
      )}

      {taskDialog && (
        <TaskDialog
          key={taskDialog.task?.id ?? 'new'}
          task={taskDialog.task}
          initial={taskDialog.initial}
          projects={workspace.projects}
          recordings={library.notes}
          pages={workspace.pages}
          onSave={async (draft) => {
            if (taskDialog.task) await changeTask(taskDialog.task.id, draft)
            else await addTask(draft)
            setTaskDialog(null)
          }}
          onDelete={() => {
            const { task } = taskDialog
            if (!task) return
            void window.memodillo.ui
              .confirm({
                title: t('Elimina task'),
                message: t('Spostare "{title}" nel Cestino?', { title: task.title }),
                confirmLabel: t('Sposta nel Cestino')
              })
              .then(async (confirmed) => {
                if (!confirmed) return
                await window.memodillo.tasks.remove(task.id)
                setTaskDialog(null)
                await reload()
              })
              .catch(showError)
          }}
          onOpenRecording={(id) => {
            setTaskDialog(null)
            void openNoteById(id)
          }}
          onOpenPage={(id) => {
            setTaskDialog(null)
            void openPageById(id)
          }}
          onClose={() => setTaskDialog(null)}
        />
      )}

      {settings.interfaceLanguage === null && (
        <LanguageDialog onChoose={(chosen) => void patch({ interfaceLanguage: chosen }).catch(showError)} />
      )}
    </div>
  )
}
