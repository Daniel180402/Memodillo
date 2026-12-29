import { t } from '@shared/i18n'
import type { ProcessProgress, Settings, SpeakerId } from '@shared/types'

interface ProcessingViewProps {
  progress: ProcessProgress | null
  channels: SpeakerId[]
  labels: Settings['speakerLabels']
  /** Whether the voice-identification stage is part of this run. */
  diarizing: boolean
  error: string | null
  onCancel: () => void
  onRetry: () => void
  onBack: () => void
}

type StageKey = ProcessProgress['stage']

export function ProcessingView({
  progress,
  channels,
  labels,
  diarizing,
  error,
  onCancel,
  onRetry,
  onBack
}: ProcessingViewProps): React.JSX.Element {
  const stages: Array<{ key: StageKey; label: string }> = [
    { key: 'preparing', label: t('Preparazione dei canali audio') },
    ...channels.map((speaker) => ({
      key: (speaker === 'me' ? 'transcribing-me' : 'transcribing-them') as StageKey,
      label: t('Trascrizione di "{v1}"', { v1: labels[speaker] })
    })),
    ...(diarizing
      ? [{ key: 'identifying-voices' as StageKey, label: t('Riconoscimento degli interlocutori') }]
      : []),
    { key: 'merging', label: t('Ricostruzione del dialogo') },
    { key: 'summarizing', label: t('Riassunto') }
  ]

  const currentIndex = progress
    ? stages.findIndex((stage) => stage.key === progress.stage)
    : 0
  // 'done' is not in the list, so treat an unknown stage as "everything finished".
  const activeIndex = progress?.stage === 'done' ? stages.length : currentIndex

  if (error) {
    return (
      <>
        <h1>{t('Elaborazione interrotta')}</h1>
        <div className="banner banner--error">
          <div className="banner__body">
            <div className="banner__title">{t('Non è stato possibile completare il riassunto')}</div>
            <div className="banner__text">{error}</div>
          </div>
        </div>
        <div className="row" style={{ marginTop: 18 }}>
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            {t('Riprova')}
          </button>
          <button type="button" className="btn" onClick={onBack}>
            {t('Rinuncia al riassunto')}
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <h1>{t('Elaborazione in corso')}</h1>
      <p className="subtitle">
        {progress?.message || t('Avvio…')} {t('Puoi lasciare la finestra aperta: tutto gira in locale.')}
      </p>

      <div className="card">
        {stages.map((stage, index) => {
          const done = index < activeIndex
          const active = index === activeIndex
          return (
            <div key={stage.key} className={`stage${!done && !active ? ' stage--pending' : ''}`}>
              <span
                className={`stage__icon${active ? ' stage__icon--active' : ''}${done ? ' stage__icon--done' : ''}`}
              >
                {done ? '✓' : ''}
              </span>
              <span className="stage__label">{stage.label}</span>
            </div>
          )
        })}

        <div className="progress">
          <div
            className={`progress__fill${progress?.progress == null ? ' progress__fill--indeterminate' : ''}`}
            style={{ width: `${Math.round((progress?.progress ?? 0) * 100)}%` }}
          />
        </div>
      </div>

      {progress?.partialSummary ? (
        <div className="card">
          <h2>{t('Riassunto in scrittura')}</h2>
          <div className="stream-preview">{progress.partialSummary}</div>
        </div>
      ) : null}

      <div className="row" style={{ marginTop: 18 }}>
        <button type="button" className="btn btn--ghost" onClick={onCancel}>
          {t('Annulla elaborazione')}
        </button>
      </div>
    </>
  )
}
