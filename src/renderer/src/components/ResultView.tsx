import { useEffect, useState } from 'react'
import type { Folder, ProcessResult, Settings, Task } from '@shared/types'
import { useAudioPlayer } from '../audio/useAudioPlayer'
import { formatDuration } from '../format'
import { AudioPlayer } from './AudioPlayer'
import { Markdown } from './Markdown'
import { Transcript } from './Transcript'
import { VoiceNames } from './VoiceNames'
import { t } from '@shared/i18n'
import { TaskLinker } from './workspace/TaskLinker'

interface ResultViewProps {
  /** Kept alive while other screens are open, so what was typed is not lost. */
  visible: boolean
  result: ProcessResult
  folders: Folder[]
  tasks: Task[]
  /** The project that was open, offered as the place to save. */
  defaultProjectId: string | null
  labels: Settings['speakerLabels']
  onSave: (input: {
    title: string
    folderId: string | null
    summary: string
    voiceNames: Record<string, string>
    /** Tasks to tie the recording to, and titles of those to create for it. */
    taskIds: string[]
    newTasks: string[]
  }) => void
  onCreateFolder: (name: string) => Promise<string>
  onExport: (title: string, summary: string, withTranscript: boolean) => void
  onDiscard: () => void
  saving: boolean
  /** Set when the recording was kept and can be played back. */
  audioUrl: string | null
}

export function ResultView({
  visible,
  result,
  folders,
  tasks,
  defaultProjectId,
  labels,
  onSave,
  onCreateFolder,
  onExport,
  onDiscard,
  saving,
  audioUrl
}: ResultViewProps): React.JSX.Element {
  const [title, setTitle] = useState(result.title)
  /** Undefined until the user picks one: the default follows the open project. */
  const [chosen, setFolderId] = useState<string | null | undefined>(undefined)
  const wanted = chosen === undefined ? defaultProjectId : chosen
  const folderId = folders.some((folder) => folder.id === wanted) ? wanted : null
  const [taskIds, setTaskIds] = useState<string[]>([])
  const [newTasks, setNewTasks] = useState<string[]>([])
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [summary, setSummary] = useState(result.summary)
  const [editing, setEditing] = useState(false)
  const [showTranscript, setShowTranscript] = useState(false)
  const player = useAudioPlayer(audioUrl)
  const audio = player.ref
  useEffect(() => {
    if (!visible) audio.current?.pause()
  }, [visible, audio])
  const [voiceNames, setVoiceNames] = useState<Record<string, string>>({})

  const confirmNewFolder = async (): Promise<void> => {
    const name = folderName.trim()
    if (!name) {
      setCreatingFolder(false)
      return
    }
    const id = await onCreateFolder(name)
    setFolderId(id)
    setFolderName('')
    setCreatingFolder(false)
  }

  return (
    <>
      <h1>{t('Riassunto pronto')}</h1>
      <p className="subtitle">
        {t('Dai un nome al riassunto, scegli il progetto, collegalo ai task e salva.')}
      </p>

      <div className="card">
        <label className="field">
          <span>{t('Titolo')}</span>
          <input
            type="text"
            className="title-input"
            value={title}
            placeholder={t('Es. Colloquio con Rossi')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label className="field" style={{ marginBottom: creatingFolder ? 10 : 0 }}>
          <span>{t('Progetto')}</span>
          <div className="row">
            <select
              value={folderId ?? ''}
              onChange={(event) => setFolderId(event.target.value || null)}
            >
              <option value="">{t('Senza progetto')}</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => setCreatingFolder((value) => !value)}
            >
              {t('Nuovo')}
            </button>
          </div>
        </label>

        {creatingFolder && (
          <div className="row">
            {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
            <input
              type="text"
              autoFocus
              placeholder={t('Nome del nuovo progetto')}
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void confirmNewFolder()
                if (event.key === 'Escape') setCreatingFolder(false)
              }}
            />
            <button type="button" className="btn btn--primary" onClick={() => void confirmNewFolder()}>
              {t('Crea')}
            </button>
          </div>
        )}

        <div className="row row--wrap faint" style={{ marginTop: 16, gap: 14 }}>
          <span>{t('Durata')} {formatDuration(result.durationMs)}</span>
          <span>{t('Lingua')} {result.language}</span>
          <span>Whisper {result.models.whisper}</span>
          <span>{result.models.provider ?? 'Ollama'} · {result.models.ollama}</span>
        </div>
      </div>

      <div className="card">
        <h2>{t('Collega ai task')}</h2>
        <TaskLinker
          tasks={tasks}
          linked={taskIds}
          pending={newTasks}
          projectId={folderId}
          onLink={(id) => setTaskIds((previous) => [...previous, id])}
          onUnlink={(id) => setTaskIds((previous) => previous.filter((other) => other !== id))}
          onCreate={(name) => setNewTasks((previous) => (previous.includes(name) ? previous : [...previous, name]))}
          onDropPending={(name) => setNewTasks((previous) => previous.filter((other) => other !== name))}
        />
      </div>

        {result.userNotes?.trim() ? (
          <div className="card">
            <div className="card__head">
              <h2>{t('I tuoi appunti')}</h2>
              <span className="faint">{t('presi durante la conversazione')}</span>
            </div>
            <pre className="user-notes">{result.userNotes}</pre>
          </div>
        ) : null}

      <div className="card">
        <div className="card__head">
          <h2>{t('Riassunto')}</h2>
          <button type="button" className="btn btn--ghost" onClick={() => setEditing((v) => !v)}>
            {editing ? t('Anteprima') : t('Modifica')}
          </button>
        </div>
        {editing ? (
          <textarea
            value={summary}
            style={{ minHeight: 360 }}
            onChange={(event) => setSummary(event.target.value)}
          />
        ) : (
          <Markdown source={summary} />
        )}
      </div>

      <div className="card">
        <div className="card__head">
          <h2>{t('Registrazione e trascrizione ({count} interventi)', { count: result.segments.length })}</h2>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setShowTranscript((value) => !value)}
          >
            {showTranscript ? t('Nascondi trascrizione') : t('Mostra trascrizione')}
          </button>
        </div>

        {audioUrl ? (
          <>
            <AudioPlayer player={player} />
            <p className="faint" style={{ marginTop: 10, marginBottom: showTranscript ? 14 : 0 }}>
              {t("Clicca una battuta per riascoltarla da quel punto. L'audio viene salvato insieme al riassunto.")}
            </p>
          </>
        ) : (
          <p className="faint" style={{ marginTop: 0 }}>
            {t("L'audio non viene conservato: puoi attivarlo in Impostazioni.")}
          </p>
        )}

        <VoiceNames
          segments={result.segments}
          labels={labels}
          voiceNames={voiceNames}
          onChange={setVoiceNames}
          onSeek={audioUrl ? player.seek : undefined}
        />

        {showTranscript && (
          <Transcript
            segments={result.segments}
            labels={labels}
            voiceNames={voiceNames}
            onSeek={audioUrl ? player.seek : undefined}
            currentTimeMs={audioUrl ? player.currentTime * 1000 : undefined}
            follow={player.playing}
          />
        )}
      </div>

      <div className="row row--wrap" style={{ marginTop: 22 }}>
        <button
          type="button"
          className="btn btn--primary btn--lg"
          onClick={() => onSave({ title, folderId, summary, voiceNames, taskIds, newTasks })}
          disabled={saving}
        >
          {saving ? t('Salvataggio…') : t('Salva nel progetto')}
        </button>
        <button type="button" className="btn" onClick={() => onExport(title, summary, false)}>
          {t('Esporta .md')}
        </button>
        <span className="spacer" />
        <button type="button" className="btn btn--danger" onClick={onDiscard} disabled={saving}>
          {t('Scarta')}
        </button>
      </div>
    </>
  )
}
