import { ImportCard } from './workspace/ImportCard'
import { useEffect, useState } from 'react'
import type {
  DownloadProgress,
  Settings,
  SystemAudioCapability,
  WhisperStatus
} from '@shared/types'
import { TEMPLATES, templateById } from '@shared/templates'
import { formatBytes } from '../format'
import { INTERFACE_LANGUAGES, getLanguage, t, type Language } from '@shared/i18n'
import { ProvidersSettings } from './ProvidersSettings'

interface PullProgress {
  model: string
  status: string
  completed: number
  total: number
  done: boolean
}

export interface StorageReport {
  audioBytes: number
  modelBytes: number
  sessionBytes: number
  pendingCompression: number
  reclaimableBytes: number
}

export interface DiarizationStatus {
  supported: boolean
  modelsInstalled: boolean
  totalBytes: number
  installedBytes: number
}

interface SettingsViewProps {
  settings: Settings
  onPatch: (patch: Partial<Settings>) => void
  whisper: WhisperStatus | null
  capability: SystemAudioCapability | null
  platform: string
  downloads: Record<string, DownloadProgress>
  pull: PullProgress | null
  diarization: DiarizationStatus | null
  storage: StorageReport | null
  compressProgress: { done: number; total: number; freed: number } | null
  onCompressAudio: () => void
  onCleanSessions: () => void
  diarizationDownload: { receivedBytes: number; totalBytes: number; done: boolean; error?: string } | null
  onDownloadDiarization: () => void
  onDeleteDiarization: () => void
  busyModel: string | null
  onDownloadModel: (name: string) => void
  onDeleteModel: (name: string) => void
  /** A summary service was added, edited or removed. */
  onProvidersChanged: () => void
  onRefresh: () => void
  onOpenScreenSettings: () => void
  onOpenMicSettings: () => void
  onOpenLog: () => void
  onRestart: () => void
  onImported: () => void
}

export function SettingsView({
  settings,
  onPatch,
  whisper,
  capability,
  platform,
  downloads,
  pull,
  diarization,
  storage,
  compressProgress,
  onCompressAudio,
  onCleanSessions,
  diarizationDownload,
  onDownloadDiarization,
  onDeleteDiarization,
  busyModel,
  onDownloadModel,
  onDeleteModel,
  onProvidersChanged,
  onRefresh,
  onOpenScreenSettings,
  onOpenMicSettings,
  onOpenLog,
  onRestart,
  onImported
}: SettingsViewProps): React.JSX.Element {
  return (
    <>
      <div className="row row--between">
        <h1>{t('Impostazioni')}</h1>
        <button type="button" className="btn" onClick={onRefresh}>
          {t('Ricontrolla')}
        </button>
      </div>
      <p className="subtitle">
        {t('Memodillo trascrive sempre in locale con whisper.cpp. Il riassunto lo scrive il servizio che scegli: Ollama in locale per tenere tutto sul computer, oppure un servizio in rete.')}
      </p>

      <div className="card">
        <label className="field" style={{ marginBottom: 0 }}>
          <span>{t("Lingua dell'app")}</span>
          <select
            value={getLanguage()}
            onChange={(event) => onPatch({ interfaceLanguage: event.target.value as Language })}
          >
            {INTERFACE_LANGUAGES.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="card">
        <div className="card__head">
          <h2>{t('Trascrizione — whisper.cpp')}</h2>
          <span className="pill">
            <span className={`dot ${whisper?.available ? 'dot--ok' : 'dot--bad'}`} />
            {whisper?.available ? t('Eseguibile trovato') : t('Eseguibile mancante')}
          </span>
        </div>

        {whisper?.available ? (
          <p className="faint" style={{ marginTop: 0 }}>
            <code>{whisper.binaryPath}</code>
          </p>
        ) : (
          <div className="banner banner--warn">
            <div className="banner__body">
              <div className="banner__title">{t('whisper.cpp non è installato')}</div>
              <div className="banner__text">
                {platform === 'darwin'
                  ? t('Installalo con "brew install whisper-cpp", oppure indica qui sotto il percorso dell\'eseguibile.')
                  : platform === 'linux'
                    ? t('Installalo dal gestore di pacchetti (su Arch: whisper.cpp da AUR), oppure indica qui sotto il percorso di whisper-cli.')
                    : t('Scarica una release di whisper.cpp e indica qui sotto il percorso di whisper-cli.exe.')}
              </div>
            </div>
          </div>
        )}

        <label className="field">
          <span>{t("Percorso personalizzato dell'eseguibile (opzionale)")}</span>
          <input
            type="text"
            value={settings.whisperBinaryPath}
            placeholder="/opt/homebrew/bin/whisper-cli"
            onChange={(event) => onPatch({ whisperBinaryPath: event.target.value })}
          />
        </label>

        <h2 style={{ marginTop: 20 }}>{t('Modelli di trascrizione')}</h2>
        {whisper?.models.map((model) => {
          const download = downloads[model.name]
          const downloading = download && !download.done
          const percent =
            downloading && download.totalBytes > 0
              ? Math.round((download.receivedBytes / download.totalBytes) * 100)
              : 0
          return (
            <div key={model.name} className="model-row">
              <div className="model-row__body">
                <div className="model-row__name">
                  {model.label}
                  {settings.whisperModel === model.name && model.installed && (
                    <span className="pill" style={{ marginLeft: 8 }}>
                      {t('in uso')}
                    </span>
                  )}
                </div>
                <div className="faint">
                  {t(model.note)} · {formatBytes(model.sizeBytes)}
                </div>
                {downloading && (
                  <div className="progress" style={{ marginTop: 7 }}>
                    <div className="progress__fill" style={{ width: `${percent}%` }} />
                  </div>
                )}
                {download?.error && (
                  <div className="faint" style={{ color: 'var(--danger)' }}>
                    {download.error}
                  </div>
                )}
              </div>
              {model.installed ? (
                <div className="row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onPatch({ whisperModel: model.name })}
                    disabled={settings.whisperModel === model.name}
                  >
                    {t('Usa')}
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={() => onDeleteModel(model.name)}
                  >
                    {t('Rimuovi')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => onDownloadModel(model.name)}
                  disabled={Boolean(downloading) || busyModel === model.name}
                >
                  {downloading ? `${percent}%` : t('Scarica')}
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className="card">
        <div className="card__head">
          <h2>
            {t('Trascrizione in diretta')} <span className="pill">{t('Sperimentale')}</span>
          </h2>
          {settings.liveTranscription && (
            <span className="pill">
              <span className={`dot ${whisper?.serverBinaryPath ? 'dot--ok' : 'dot--bad'}`} />
              {whisper?.serverBinaryPath ? t('whisper-server trovato') : t('whisper-server mancante')}
            </span>
          )}
        </div>
        <p className="faint" style={{ marginTop: 0 }}>
          {t('Funzione sperimentale: mostra la trascrizione mentre parli, con qualche secondo di ritardo. Di default è spenta e la trascrizione avviene a fine call. Può avere ancora difetti: se qualcosa non va, la registrazione continua comunque e la call viene trascritta per intero alla fine.')}
        </p>
        <div className="banner banner--warn">
          <div className="banner__body">
            <div className="banner__title">{t('Può rallentare il computer durante la riunione')}</div>
            <div className="banner__text">
              {t("whisper gira per tutta la durata della call, insieme all'app della videochiamata. Senza una GPU, o con un modello grande, l'audio o il video della call possono scattare e la trascrizione può accumulare ritardo. Per la diretta conviene un modello piccolo (Base o Small).")}
            </div>
          </div>
        </div>
        <label
          className={`toggle${settings.liveTranscription ? ' toggle--on' : ''}`}
          style={{ marginBottom: 14 }}
        >
          <input
            type="checkbox"
            checked={settings.liveTranscription}
            onChange={(event) => onPatch({ liveTranscription: event.target.checked })}
          />
          <span>
            <span className="toggle__label">{t('Trascrivi durante la call (sperimentale)')}</span>
            <span className="toggle__hint">
              {t('Usa whisper-server, che Memodillo avvia a inizio registrazione e chiude alla fine.')}
            </span>
          </span>
        </label>

        {settings.liveTranscription && !whisper?.serverBinaryPath && (
          <p className="banner banner--warn" style={{ marginBottom: 14 }}>
            {t('Non trovo whisper-server: deve stare nella stessa cartella di whisper-cli o nel PATH. Senza, la registrazione funziona lo stesso e la trascrizione avviene a fine call.')}
          </p>
        )}

        {settings.liveTranscription && (
          <>
            <label className="field" style={{ marginBottom: 14 }}>
              <span>{t('Modello per la diretta')}</span>
              <select
                value={settings.liveWhisperModel}
                onChange={(event) => onPatch({ liveWhisperModel: event.target.value })}
              >
                <option value="">{t('Lo stesso della trascrizione finale')}</option>
                {whisper?.models
                  .filter((model) => model.installed)
                  .map((model) => (
                    <option key={model.name} value={model.name}>
                      {model.label}
                    </option>
                  ))}
              </select>
            </label>
            <label
              className={`toggle${settings.reuseLiveTranscript ? ' toggle--on' : ''}`}
              style={{ marginBottom: 0 }}
            >
              <input
                type="checkbox"
                checked={settings.reuseLiveTranscript}
                onChange={(event) => onPatch({ reuseLiveTranscript: event.target.checked })}
              />
              <span>
                <span className="toggle__label">{t('Riusa la diretta a fine call')}</span>
                <span className="toggle__hint">
                  {t('Salta la trascrizione finale e passa subito al riassunto. Più veloce, ma meno precisa: la diretta lavora a pezzi di pochi secondi. Se la diretta si è interrotta, la call viene comunque ritrascritta per intero.')}
                </span>
              </span>
            </label>
          </>
        )}
      </div>

      <ProvidersSettings pull={pull} onChanged={onProvidersChanged} />

      {platform === 'darwin' && (
        <div className="card">
          <div className="card__head">
            <h2>{t('Permessi di macOS')}</h2>
            <span className="pill">
              <span
                className={`dot ${capability?.permission === 'granted' ? 'dot--ok' : capability?.permission === 'denied' ? 'dot--bad' : 'dot--warn'}`}
              />
              {capability?.permission === 'granted'
                ? t('Registrazione schermo concessa')
                : capability?.permission === 'denied'
                  ? t('Registrazione schermo negata')
                  : t('Registrazione schermo da verificare')}
            </span>
          </div>
          <p className="faint" style={{ marginTop: 0 }}>
            {t('Per sentire il tuo interlocutore, Memodillo usa ScreenCaptureKit: macOS lo classifica sotto "Registrazione schermo e audio di sistema". Non vengono salvate immagini dello schermo, solo l\'audio. Dopo aver concesso il permesso, riavvia l\'app.')}
          </p>
          <div className="row row--wrap">
            <button type="button" className="btn" onClick={onOpenScreenSettings}>
              {t('Apri impostazioni registrazione schermo')}
            </button>
            <button type="button" className="btn" onClick={onOpenMicSettings}>
              {t('Apri impostazioni microfono')}
            </button>
            <button type="button" className="btn btn--primary" onClick={onRestart}>
              {t('Riavvia Memodillo')}
            </button>
          </div>
          <p className="faint" style={{ marginBottom: 0, marginTop: 14 }}>
            {t("Se l'audio di sistema resta muto, il log diagnostico riporta esattamente cosa ha risposto macOS alla richiesta di cattura.")}{' '}
            <button type="button" className="link" onClick={onOpenLog}>
              {t('Mostra il log nel Finder')}
            </button>
          </p>
        </div>
      )}

      <NotesLocation settings={settings} onPatch={onPatch} />

      <ImportCard onImported={onImported} />

      <div className="card">
        <div className="card__head">
          <h2>{t('Spazio su disco')}</h2>
          {storage && (
            <span className="faint">
              {t('{size} in totale', { size: formatBytes(storage.audioBytes + storage.modelBytes + storage.sessionBytes) })}
            </span>
          )}
        </div>

        {storage && (
          <>
            <div className="model-row">
              <div className="model-row__body">
                <div className="model-row__name">{t('Registrazioni')}</div>
                <div className="faint">
                  {formatBytes(storage.audioBytes)}
                  {storage.pendingCompression > 0 &&
                    t(' · {pendingCompression} non ancora compresse', { pendingCompression: storage.pendingCompression })}
                </div>
                {compressProgress && compressProgress.done < compressProgress.total && (
                  <div className="progress" style={{ marginTop: 7 }}>
                    <div
                      className="progress__fill"
                      style={{
                        width: `${Math.round((compressProgress.done / compressProgress.total) * 100)}%`
                      }}
                    />
                  </div>
                )}
              </div>
              {storage.pendingCompression > 0 && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={onCompressAudio}
                  disabled={Boolean(
                    compressProgress && compressProgress.done < compressProgress.total
                  )}
                >
                  {compressProgress && compressProgress.done < compressProgress.total
                    ? `${compressProgress.done}/${compressProgress.total}`
                    : t('Comprimi, libera ~{v1}', { v1: formatBytes(storage.reclaimableBytes) })}
                </button>
              )}
            </div>

            <div className="model-row">
              <div className="model-row__body">
                <div className="model-row__name">{t('Modelli')}</div>
                <div className="faint">{t('{size} · costo fisso', { size: formatBytes(storage.modelBytes) })}</div>
              </div>
            </div>

            <div className="model-row">
              <div className="model-row__body">
                <div className="model-row__name">{t('File temporanei')}</div>
                <div className="faint">
                  {storage.sessionBytes > 0
                    ? t('{v1} di registrazioni mai archiviate', { v1: formatBytes(storage.sessionBytes) })
                    : t('Nessun residuo')}
                </div>
              </div>
              {storage.sessionBytes > 0 && (
                <button type="button" className="btn" onClick={onCleanSessions}>
                  {t('Svuota')}
                </button>
              )}
            </div>

            <p className="faint" style={{ marginBottom: 0, marginTop: 12 }}>
              {t('Le registrazioni vengono compresse in Opus subito dopo il salvataggio: circa un nono dello spazio, senza perdita udibile sul parlato. Il WAV non compresso serve solo durante la trascrizione.')}
            </p>
          </>
        )}
      </div>

      <div className="card">
        <div className="card__head">
          <h2>{t('Riconoscimento degli interlocutori')}</h2>
          <span className="pill">
            <span
              className={`dot ${diarization?.modelsInstalled ? 'dot--ok' : diarization?.supported ? 'dot--warn' : 'dot--bad'}`}
            />
            {diarization?.modelsInstalled
              ? t('Pronto')
              : diarization?.supported
                ? t('Modelli da scaricare')
                : t('Non disponibile')}
          </span>
        </div>

        <p className="faint" style={{ marginTop: 0 }}>
          {t('Separa le voci delle persone collegate, così la trascrizione distingue chi ha detto cosa invece di mettere tutti sotto un unico "{name}". Funziona sul canale dell\'audio di sistema; la tua voce arriva già dal microfono ed è sempre distinta.', { name: settings.speakerLabels.them })}
        </p>

        {!diarization?.supported && (
          <div className="banner banner--warn">
            <div className="banner__body">
              <div className="banner__text">
                {t('La libreria di riconoscimento non è disponibile su questa piattaforma.')}
              </div>
            </div>
          </div>
        )}

        {diarization?.supported && !diarization.modelsInstalled && (
          <div className="model-row">
            <div className="model-row__body">
              <div className="model-row__name">{t('Modelli di riconoscimento')}</div>
              <div className="faint">
                {t('Segmentazione dei turni e confronto dei timbri ·')}{' '}
                {formatBytes(diarization.totalBytes)}
              </div>
              {diarizationDownload && !diarizationDownload.done && (
                <div className="progress" style={{ marginTop: 7 }}>
                  <div
                    className="progress__fill"
                    style={{
                      width: `${
                        diarizationDownload.totalBytes > 0
                          ? Math.round(
                              (diarizationDownload.receivedBytes /
                                diarizationDownload.totalBytes) *
                                100
                            )
                          : 0
                      }%`
                    }}
                  />
                </div>
              )}
              {diarizationDownload?.error && (
                <div className="faint" style={{ color: 'var(--danger)' }}>
                  {diarizationDownload.error}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={onDownloadDiarization}
              disabled={Boolean(diarizationDownload && !diarizationDownload.done)}
            >
              {diarizationDownload && !diarizationDownload.done ? t('Scarico…') : t('Scarica')}
            </button>
          </div>
        )}

        {diarization?.modelsInstalled && (
          <>
            <label
              className={`toggle${settings.diarization ? ' toggle--on' : ''}`}
              style={{ marginBottom: 14 }}
            >
              <input
                type="checkbox"
                checked={settings.diarization}
                onChange={(event) => onPatch({ diarization: event.target.checked })}
              />
              <span>
                <span className="toggle__label">{t('Distingui gli interlocutori')}</span>
                <span className="toggle__hint">
                  {t('Aggiunge qualche secondo di elaborazione ogni minuto registrato.')}
                </span>
              </span>
            </label>

            <label className="field" style={{ marginBottom: 10 }}>
              <span>{t('Quante persone collegate, oltre a te')}</span>
              <select
                value={String(settings.expectedSpeakers)}
                onChange={(event) =>
                  onPatch({ expectedSpeakers: Number(event.target.value) })
                }
                disabled={!settings.diarization}
              >
                <option value="1">{t('1 — non distinguere')}</option>
                {[2, 3, 4, 5, 6, 7, 8].map((count) => (
                  <option key={count} value={String(count)}>
                    {t('{count} persone', { count })}
                  </option>
                ))}
              </select>
            </label>
            <div className="banner banner--warn" style={{ marginBottom: 0 }}>
              <div className="banner__body">
                <div className="banner__text">
                  {t('Il numero va dichiarato: su audio di call reale il rilevamento automatico si è rivelato inservibile — su una conversazione con')}{' '}
                  <strong>{t('un solo')}</strong>{' '}
                  {t('interlocutore ne ha contati 38 — e non viene più offerto. Una stima sbagliata degrada con grazia, indovinare no. Puoi cambiare il numero anche subito prima di avviare una registrazione.')}
                </div>
              </div>
            </div>

            <div className="row">
              <button type="button" className="btn btn--danger" onClick={onDeleteDiarization}>
                {t('Rimuovi i modelli ({size})', { size: formatBytes(diarization.installedBytes) })}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>{t('Tipo di conversazione predefinito')}</h2>
        <label className="field" style={{ marginBottom: 8 }}>
          <span>{t('Puoi comunque cambiarlo prima di ogni registrazione')}</span>
          <select
            value={settings.template}
            onChange={(event) => onPatch({ template: event.target.value })}
          >
            {TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>
                {t(template.label)}
              </option>
            ))}
          </select>
        </label>
        <p className="faint" style={{ marginBottom: 0 }}>
          {t(templateById(settings.template).hint)}
        </p>
      </div>

      <div className="card">
        <h2>{t('Chi sei')}</h2>
        <label className="field">
          <span>{t('Il tuo nome')}</span>
          <input
            type="text"
            value={settings.userName}
            placeholder={t('Es. Daniel')}
            onChange={(event) => onPatch({ userName: event.target.value })}
          />
        </label>
        <p className="faint" style={{ marginTop: -8 }}>
          {t('Serve al riassunto per capire che quando il tuo interlocutore ti chiama per nome sta parlando con te, e per intestarti le azioni da fare. Aiuta anche la trascrizione a scrivere il nome correttamente.')}
        </p>

        <label className="field" style={{ marginBottom: 0 }}>
          <span>{t('Termini ricorrenti (facoltativo)')}</span>
          <input
            type="text"
            value={settings.vocabulary}
            placeholder={t('Nomi di colleghi, clienti, prodotti, sigle…')}
            onChange={(event) => onPatch({ vocabulary: event.target.value })}
          />
        </label>
        <p className="faint" style={{ marginTop: 6, marginBottom: 0 }}>
          {t('Separa con virgole. La trascrizione tende a rendere i nomi propri con la parola comune più vicina: elencarli qui la indirizza.')}
        </p>
      </div>

      <div className="card">
        <h2>{t('Audio e trascrizione')}</h2>
        <div className="grid-2" style={{ marginBottom: 14 }}>
          <label className={`toggle${settings.echoCancellation ? ' toggle--on' : ''}`}>
            <input
              type="checkbox"
              checked={settings.echoCancellation}
              onChange={(event) => onPatch({ echoCancellation: event.target.checked })}
            />
            <span>
              <span className="toggle__label">{t("Cancellazione dell'eco")}</span>
              <span className="toggle__hint">
                {t("Utile con gli altoparlanti, per ridurre il rientro della voce dell'interlocutore nel microfono. Non è però garantita sull'audio di altre app: per una separazione sicura delle due voci usa le cuffie.")}
              </span>
            </span>
          </label>
          <label className={`toggle${settings.noiseSuppression ? ' toggle--on' : ''}`}>
            <input
              type="checkbox"
              checked={settings.noiseSuppression}
              onChange={(event) => onPatch({ noiseSuppression: event.target.checked })}
            />
            <span>
              <span className="toggle__label">{t('Riduzione del rumore')}</span>
              <span className="toggle__hint">{t('Migliora la trascrizione in ambienti rumorosi.')}</span>
            </span>
          </label>
        </div>

        <label className={`toggle${settings.keepAudio ? ' toggle--on' : ''}`} style={{ marginBottom: 14 }}>
          <input
            type="checkbox"
            checked={settings.keepAudio}
            onChange={(event) => onPatch({ keepAudio: event.target.checked })}
          />
          <span>
            <span className="toggle__label">{t("Conserva l'audio registrato")}</span>
            <span className="toggle__hint">
              {t('Salva i file WAV accanto al riassunto. Disattiva per tenere solo il testo.')}
            </span>
          </span>
        </label>

        <div className="grid-2">
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t('Come chiamare te')}</span>
            <input
              type="text"
              value={settings.speakerLabels.me}
              onChange={(event) =>
                onPatch({ speakerLabels: { ...settings.speakerLabels, me: event.target.value } })
              }
            />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t("Come chiamare l'altra persona")}</span>
            <input
              type="text"
              value={settings.speakerLabels.them}
              onChange={(event) =>
                onPatch({ speakerLabels: { ...settings.speakerLabels, them: event.target.value } })
              }
            />
          </label>
        </div>

        <label className="field" style={{ marginTop: 14, marginBottom: 0 }}>
          <span>{t('Thread di trascrizione (0 = automatico)')}</span>
          <input
            type="text"
            inputMode="numeric"
            value={String(settings.whisperThreads)}
            onChange={(event) => {
              const parsed = Number(event.target.value.replace(/\D/g, ''))
              onPatch({ whisperThreads: Number.isFinite(parsed) ? parsed : 0 })
            }}
          />
        </label>
      </div>
    </>
  )
}

/** Turns a title into the folder name the chosen convention produces, for the preview. */
function previewName(title: string, naming: Settings['noteNaming']): string {
  if (naming === 'snake') {
    return title
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '')
  }
  return title.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim()
}

function NotesLocation({
  settings,
  onPatch
}: {
  settings: Settings
  onPatch: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  const [defaultDir, setDefaultDir] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [moving, setMoving] = useState(false)

  useEffect(() => {
    void window.memodillo.notes.defaultDirectory().then(setDefaultDir)
  }, [])

  const current = settings.notesDirectory || defaultDir
  const sample = t('Riunione con Marco: budget 2027')

  const choose = async (): Promise<void> => {
    setMessage(null)
    const result = await window.memodillo.notes.chooseDirectory()
    if (result.error) setMessage({ ok: false, text: result.error })
    else if (result.path) onPatch({ notesDirectory: result.path })
  }

  const reorganize = async (): Promise<void> => {
    setMoving(true)
    setMessage(null)
    try {
      const result = await window.memodillo.notes.reorganize()
      setMessage(
        result.failed.length > 0
          ? {
              ok: false,
              text: t('Rinominate {moved} registrazioni; non sono riuscito con: {v2}. Dettagli nel log.', { moved: result.moved, v2: result.failed.join(', ') })
            }
          : {
              ok: true,
              text:
                result.moved > 0
                  ? t('Fatto: {moved} registrazioni rinominate.', { moved: result.moved })
                  : t('I nomi sono già tutti a posto.')
            }
      )
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message })
    } finally {
      setMoving(false)
    }
  }

  return (
    <div className="card">
      <h2>{t('Dove salvare i progetti')}</h2>
      <p className="faint" style={{ marginTop: 0 }}>
        {t('Ogni progetto è una cartella con dentro')} <code>Appunti</code>, <code>Task</code> {t('e')}{' '}
        <code>Registrazioni</code>{t(": file Markdown normali, che puoi aprire anche con Obsidian. Scegliendo un'altra cartella vedrai i progetti che contiene; quelli di adesso restano dove sono.")}
      </p>

      <label className="field">
        <span>{t('Cartella')}</span>
        <input type="text" value={current} readOnly />
      </label>
      <div className="row row--wrap" style={{ marginBottom: 16 }}>
        <button type="button" className="btn" onClick={() => void choose()}>
          {t('Scegli cartella…')}
        </button>
        {settings.notesDirectory && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => onPatch({ notesDirectory: '' })}
          >
            {t('Usa quella predefinita')}
          </button>
        )}
      </div>

      <label className="field">
        <span>{t('Nome della cartella di ogni registrazione')}</span>
        <select
          value={settings.noteNaming}
          onChange={(event) => onPatch({ noteNaming: event.target.value as Settings['noteNaming'] })}
        >
          <option value="title">{t('Titolo normale —')} {previewName(sample, 'title')}</option>
          <option value="snake">{t('snake_case —')} {previewName(sample, 'snake')}</option>
        </select>
      </label>
      <p className="faint" style={{ marginTop: 6 }}>
        {t('Se due registrazioni hanno lo stesso titolo, alla seconda viene aggiunto un numero. Quando ne rinomini una, la sua cartella viene rinominata di conseguenza.')}
      </p>

      <p className="faint" style={{ marginBottom: 10 }}>
        {t('Il nome vale per le nuove registrazioni. Per applicarlo anche a quelle già salvate:')}
      </p>
      <div className="row row--wrap">
        <button type="button" className="btn" onClick={() => void reorganize()} disabled={moving}>
          {moving ? t('Rinomina in corso…') : t('Rinomina le registrazioni esistenti')}
        </button>
        {message && (
          <span className="pill">
            <span className={`dot ${message.ok ? 'dot--ok' : 'dot--bad'}`} />
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}
