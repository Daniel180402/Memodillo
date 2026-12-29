import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  TaskStatus,
  Workspace,
  WhisperStatus
} from '@shared/types'
import { startCapture, listMicrophones, type CaptureHandle } from './audio/capture'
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
import { PageView } from './components/workspace/PageView'
import { ProjectView, type ProjectTab } from './components/workspace/ProjectView'
import { TaskDialog, type TaskDraft } from './components/workspace/TaskDialog'
import { TaskLinker } from './components/workspace/TaskLinker'
import { timecode } from './format'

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

/** Preference order when auto-picking a summariser the user already has. */
const PREFERRED_OLLAMA = ['qwen2.5', 'llama3.1', 'llama3.2', 'gemma2', 'mistral']

export function App(): React.JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [library, setLibrary] = useState<Library>({ folders: [], notes: [] })
  const [workspace, setWorkspace] = useState<Workspace>({ projects: [], tasks: [], pages: [] })
  const [tab, setTab] = useState<ProjectTab>('all')
  const [openPage, setOpenPage] = useState<Page | null>(null)
  /** The task on show, or the blank one being written. */
  const [taskDialog, setTaskDialog] = useState<{ task: Task | null; initial: TaskDraft } | null>(null)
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
    setFatal(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error))
  }, [])

  useEffect(() => {
    const onFocus = (): void => void reload().catch(showError)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload, showError])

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
        title: 'Motore di trascrizione mancante',
        text:
          platform === 'darwin'
            ? 'Installa whisper.cpp con "brew install whisper-cpp", poi ricontrolla dalle impostazioni.'
            : platform === 'linux'
              ? 'Installa whisper.cpp dal gestore di pacchetti (deve fornire whisper-cli) oppure indicane il percorso nelle impostazioni.'
              : 'Indica il percorso di whisper-cli.exe nelle impostazioni.',
        action: { label: 'Impostazioni', run: () => setScreen('settings') }
      })
    } else if (whisper && installed.length === 0) {
      found.push({
        title: 'Nessun modello di trascrizione',
        text: 'Scarica almeno un modello whisper (Small è il compromesso consigliato per l\'italiano).',
        action: { label: 'Scarica', run: () => setScreen('settings') }
      })
    }

    if (summaryProvider && providerCheck && !providerCheck.ok) {
      found.push({
        title: `Il riassunto con "${summaryProvider.name}" non è disponibile`,
        text: `${providerCheck.detail} Scegli un altro servizio qui sotto o sistemalo nelle impostazioni.`,
        action: providerCheck.canStart
          ? {
              label: 'Avvia Ollama',
              run: () => {
                void window.memodillo.ollama
                  .start(summaryProvider.baseUrl)
                  .then(() => refreshEngines())
              }
            }
          : { label: 'Impostazioni', run: () => setScreen('settings') }
      })
    }

    if (
      settings.captureSystem &&
      capability?.mode === 'macos-screencapturekit' &&
      capability.permission === 'denied'
    ) {
      found.push({
        title: 'Permesso per l\'audio di sistema negato',
        text: 'Attiva Memodillo in Privacy e sicurezza → Registrazione schermo e audio di sistema, poi riavvia l\'app.',
        action: {
          label: 'Apri impostazioni',
          run: () => void window.memodillo.system.openScreenRecordingSettings()
        }
      })
    }

    return found
  }, [settings, whisper, summaryProvider, providerCheck, capability, platform, refreshEngines])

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
              "Il canale dell'audio di sistema non ha ricevuto alcun dato dal sistema."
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
      title: 'Elimina progetto',
      message: `Eliminare il progetto "${name}"?`,
      detail:
        'Task, appunti e registrazioni non vengono eliminati: passano in "Senza progetto". Altri file messi a mano nella cartella finiscono nel Cestino.',
      confirmLabel: 'Elimina progetto'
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
  const newTask = (status: TaskStatus): void =>
    setTaskDialog({
      task: null,
      initial: { title: '', projectId: currentProject, status, people: [], link: '', note: '', recordings: [], pages: [] }
    })

  const openPageById = async (id: string): Promise<void> => {
    const page = await window.memodillo.pages.get(id)
    if (page) {
      setOpenPage(page)
      setScreen('page')
    } else {
      await reload()
    }
  }

  const createPage = async (): Promise<void> => {
    try {
      const page = await window.memodillo.pages.create({ title: 'Senza titolo', projectId: currentProject })
      await reload()
      setOpenPage(page)
      setScreen('page')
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
      setOpenNote(note)
      setScreen('note')
    }
  }

  if (!settings) {
    return (
      <div className="app" style={{ gridTemplateColumns: '1fr' }}>
        <div className="empty" style={{ alignSelf: 'center' }}>
          Caricamento…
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
        onResumeRecording={() => setScreen('recording')}
        processing={
          queue.length > 0 && view !== 'processing'
            ? { count: queue.length, failed: queue.some((job) => job.error) }
            : null
        }
        onResumeProcessing={() => setScreen('processing')}
        pendingResults={view === 'result' ? 0 : results.length}
        onResumeResult={() => setScreen('result')}
        onSelect={(next) => {
          setSelection(next)
          setOpenNote(null)
          setOpenPage(null)
          setScreen('library')
        }}
        onNewRecording={() => setScreen('record')}
        onOpenSettings={() => setScreen('settings')}
        onCreateFolder={(name) => void createFolder(name).then(setSelection, showError)}
        onRenameFolder={(id, name) => {
          void window.memodillo.library.renameFolder(id, name).catch(showError).then(reload)
        }}
        onDeleteFolder={(id, name) => void deleteFolder(id, name)}
      />

      <div className="main">
        <div className="main__drag" />
        <div className={`main__body${view === 'library' ? ' main__body--full' : view === 'note' || view === 'result' ? ' main__body--wide' : ''}`}>
          {fatal && (
            <div className="banner banner--error">
              <div className="banner__body">
                <div className="banner__title">Qualcosa è andato storto</div>
                <div className="banner__text">{fatal}</div>
              </div>
              <button type="button" className="btn btn--ghost" onClick={() => setFatal(null)}>
                Chiudi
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

          {view === 'result' && result && (
            <ResultView
              key={result.sessionId}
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
                    title: 'Scarta riassunto',
                    message: 'Scartare questo riassunto?',
                    detail:
                      'Il testo e la registrazione verranno eliminati definitivamente. Trascrizione e riassunto andrebbero rifatti da capo.',
                    confirmLabel: 'Scarta'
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
          )}

          {view === 'library' && (
            <ProjectView
              library={library}
              workspace={workspace}
              selection={selection}
              tab={tab}
              onTab={setTab}
              onOpenTask={editTask}
              onOpenPage={(id) => void openPageById(id)}
              onOpenRecording={(id) => void openNoteById(id)}
              onMoveTask={(id, status) => void changeTask(id, { status })}
              onNewTask={newTask}
              onNewPage={() => void createPage()}
              onNewRecording={() => setScreen('record')}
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
              onBack={() => setScreen('library')}
              onDelete={() => {
                void window.memodillo.ui
                  .confirm({
                    title: 'Elimina pagina',
                    message: `Spostare "${openPage.title}" nel Cestino?`,
                    confirmLabel: 'Sposta nel Cestino'
                  })
                  .then(async (confirmed) => {
                    if (!confirmed) return
                    await window.memodillo.pages.remove(openPage.id)
                    setScreen('library')
                    setOpenPage(null)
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
              onBack={() => {
                setOpenNote(null)
                setScreen('library')
              }}
              onUpdate={(changes) => {
                void window.memodillo.notes.update(openNote.id, changes).then((next) => {
                  setLibrary(next)
                  setOpenNote((previous) =>
                    previous ? { ...previous, ...changes, summary: changes.summary ?? previous.summary } : previous
                  )
                })
              }}
              onDelete={() => {
                void window.memodillo.notes.remove(openNote.id).then((next) => {
                  setLibrary(next)
                  setOpenNote(null)
                  setScreen('library')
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
              onBack={() => setScreen('library')}
              onImported={() => {
                void reload()
                void window.memodillo.settings.get().then(setSettings).then(refreshEngines)
              }}
            />
          )}
        </div>
      </div>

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
                title: 'Elimina task',
                message: `Spostare "${task.title}" nel Cestino?`,
                confirmLabel: 'Sposta nel Cestino'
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
    </div>
  )
}
