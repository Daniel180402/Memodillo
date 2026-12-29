import { useEffect, useRef, useState } from 'react'
import type { Folder, Note, Settings } from '@shared/types'
import { useAudioPlayer } from '../audio/useAudioPlayer'
import { formatDate, formatDuration } from '../format'
import { AudioPlayer } from './AudioPlayer'
import { Markdown } from './Markdown'
import { Transcript } from './Transcript'
import { t } from '@shared/i18n'
import { VoiceNames } from './VoiceNames'

interface NoteDetailProps {
  note: Note
  folders: Folder[]
  labels: Settings['speakerLabels']
  /** Ties the recording to tasks of the board. */
  linker: React.ReactNode
  onUpdate: (patch: {
    title?: string
    folderId?: string | null
    summary?: string
    voiceNames?: Record<string, string>
  }) => void
  onDelete: () => void
  onExport: (withTranscript: boolean) => void
  onReveal: () => void
}

export function NoteDetail({
  note,
  folders,
  labels,
  linker,
  onUpdate,
  onDelete,
  onExport,
  onReveal
}: NoteDetailProps): React.JSX.Element {
  const [title, setTitle] = useState(note.title)
  const [summary, setSummary] = useState(note.summary)
  const [editing, setEditing] = useState(false)
  const [showTranscript, setShowTranscript] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const player = useAudioPlayer(note.hasAudio ? `memodillo-audio://note/${note.id}` : null)
  const [voiceNames, setVoiceNames] = useState<Record<string, string>>(note.voiceNames ?? {})

  // Going elsewhere halfway through an edit keeps it; "Annulla" is what drops it.
  const saveEdit = useRef<() => void>(() => undefined)
  saveEdit.current = () => {
    if (editing && !confirmDelete && summary !== note.summary) onUpdate({ summary })
  }
  useEffect(() => () => saveEdit.current(), [])

  return (
    <>
      <div className="card">
        <label className="field">
          <span>{t('Titolo')}</span>
          <input
            type="text"
            className="title-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => title.trim() && title !== note.title && onUpdate({ title })}
          />
        </label>

        <label className="field" style={{ marginBottom: 0 }}>
          <span>{t('Progetto')}</span>
          <select
            value={note.folderId ?? ''}
            onChange={(event) => onUpdate({ folderId: event.target.value || null })}
          >
            <option value="">{t('Senza progetto')}</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>

        <div className="row row--wrap faint" style={{ marginTop: 16, gap: 14 }}>
          <span>{formatDate(note.createdAt)}</span>
          <span>{t('Durata')} {formatDuration(note.durationMs)}</span>
          <span>{t('Lingua')} {note.language}</span>
          <span>Whisper {note.models.whisper}</span>
          <span>{note.models.provider ?? 'Ollama'} · {note.models.ollama}</span>
        </div>
      </div>

      <div className="card">
        <h2>{t('Task collegati')}</h2>
        {linker}
      </div>

        {note.userNotes?.trim() ? (
          <div className="card">
            <div className="card__head">
              <h2>{t('I tuoi appunti')}</h2>
              <span className="faint">{t('presi durante la conversazione')}</span>
            </div>
            <pre className="user-notes">{note.userNotes}</pre>
          </div>
        ) : null}

      <div className="card">
        <div className="card__head">
          <h2>{t('Riassunto')}</h2>
          <div className="row">
            {editing && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  onUpdate({ summary })
                  setEditing(false)
                }}
              >
                {t('Salva modifiche')}
              </button>
            )}
            <button type="button" className="btn btn--ghost" onClick={() => setEditing((v) => !v)}>
              {editing ? t('Annulla') : t('Modifica')}
            </button>
          </div>
        </div>
        {editing ? (
          <textarea
            value={summary}
            style={{ minHeight: 360 }}
            onChange={(event) => setSummary(event.target.value)}
          />
        ) : (
          <Markdown source={note.summary} />
        )}
      </div>

      <div className="card">
        <div className="card__head">
          <h2>{t('Registrazione e trascrizione')}</h2>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setShowTranscript((value) => !value)}
          >
            {showTranscript ? t('Nascondi trascrizione') : t('Mostra trascrizione')}
          </button>
        </div>

        {note.hasAudio ? (
          <>
            <AudioPlayer player={player} />
            <p className="faint" style={{ marginTop: 10, marginBottom: showTranscript ? 14 : 0 }}>
              {t('Clicca una battuta per riascoltarla da quel punto.')}
            </p>
          </>
        ) : (
          <p className="faint" style={{ marginTop: 0 }}>
            {t("Per questa nota non è stato conservato l'audio.")}
          </p>
        )}

        <VoiceNames
          segments={note.segments}
          labels={labels}
          voiceNames={voiceNames}
          onChange={(next) => {
            setVoiceNames(next)
            onUpdate({ voiceNames: next })
          }}
          onSeek={note.hasAudio ? player.seek : undefined}
        />

        {showTranscript && (
          <Transcript
            segments={note.segments}
            labels={labels}
            voiceNames={voiceNames}
            onSeek={note.hasAudio ? player.seek : undefined}
            currentTimeMs={note.hasAudio ? player.currentTime * 1000 : undefined}
            follow={player.playing}
          />
        )}
      </div>

      <div className="row row--wrap" style={{ marginTop: 22 }}>
        <button type="button" className="btn" onClick={() => onExport(false)}>
          {t('Esporta riassunto')}
        </button>
        <button type="button" className="btn" onClick={() => onExport(true)}>
          {t('Esporta con trascrizione')}
        </button>
        <button type="button" className="btn" onClick={onReveal}>
          {/Mac/.test(navigator.platform) ? t('Mostra nel Finder') : t('Mostra nella cartella')}
        </button>
        <span className="spacer" />
        {confirmDelete ? (
          <>
            <span className="faint">{t('Spostare nel Cestino?')}</span>
            <button type="button" className="btn btn--danger" onClick={onDelete}>
              {t('Sì, elimina')}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmDelete(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" className="btn btn--danger" onClick={() => setConfirmDelete(true)}>
            {t('Elimina')}
          </button>
        )}
      </div>
    </>
  )
}
