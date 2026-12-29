import { useCallback, useEffect, useState } from 'react'
import { msg, t } from '@shared/i18n'
import type { ProviderCheck, ProviderConfig, ProviderKind, ProviderView } from '@shared/types'

interface PullProgress {
  model: string
  status: string
  completed: number
  total: number
  done: boolean
}

const KIND_LABEL: Record<ProviderKind, string> = {
  ollama: 'Ollama',
  openai: msg('Compatibile OpenAI'),
  anthropic: msg('API Anthropic'),
  'claude-code': 'Claude Code'
}

interface Preset {
  label: string
  hint: string
  make: () => Omit<ProviderConfig, 'id'>
}

const BLANK = { contextLength: 0, cliPath: '' }

const PRESETS: Preset[] = [
  {
    label: msg('Ollama su questo computer'),
    hint: msg('Tutto resta in locale.'),
    make: () => ({ ...BLANK, name: t('Ollama locale'), kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: '' })
  },
  {
    label: msg('Ollama su un altro computer'),
    hint: msg('Un server Ollama in rete, per esempio con una GPU più potente.'),
    make: () => ({ ...BLANK, name: t('Ollama remoto'), kind: 'ollama', baseUrl: 'http://', model: '' })
  },
  {
    label: 'OpenRouter',
    hint: msg('Centinaia di modelli con una sola chiave API.'),
    make: () => ({ ...BLANK, name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: '' })
  },
  {
    label: msg('Compatibile OpenAI'),
    hint: msg('Hermes, LM Studio, llama.cpp server, vLLM o qualsiasi servizio con /v1/chat/completions.'),
    make: () => ({ ...BLANK, name: t('Server compatibile OpenAI'), kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', model: '' })
  },
  {
    label: msg('Claude (API Anthropic)'),
    hint: msg('Con una chiave API di console.anthropic.com, a consumo.'),
    make: () => ({ ...BLANK, name: 'Claude', kind: 'anthropic', baseUrl: '', model: 'claude-opus-5-5' })
  },
  {
    label: 'Claude Code',
    hint: msg('Usa il tuo abbonamento Claude tramite il comando "claude" già installato.'),
    make: () => ({ ...BLANK, name: 'Claude Code', kind: 'claude-code', baseUrl: '', model: 'sonnet' })
  }
]

const SUGGESTED_OLLAMA = ['qwen2.5:7b', 'llama3.2:3b', 'gemma2:9b', 'qwen2.5:14b']

function needsKey(kind: ProviderKind): 'required' | 'optional' | 'none' {
  if (kind === 'anthropic') return 'required'
  if (kind === 'openai') return 'optional'
  return 'none'
}

export function ProvidersSettings({
  pull,
  onChanged
}: {
  pull: PullProgress | null
  /** Called after anything was saved, so the rest of the app reloads. */
  onChanged: () => void
}): React.JSX.Element {
  const [providers, setProviders] = useState<ProviderView[]>([])
  const [defaultId, setDefaultId] = useState('')
  const [encrypted, setEncrypted] = useState(true)
  const [checks, setChecks] = useState<Record<string, ProviderCheck | 'checking'>>({})
  const [draft, setDraft] = useState<ProviderConfig | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [keyInput, setKeyInput] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [pullModel, setPullModel] = useState('')
  const [pullTarget, setPullTarget] = useState('')

  const load = useCallback(async (): Promise<ProviderView[]> => {
    const list = await window.memodillo.providers.list()
    setProviders(list.providers)
    setDefaultId(list.defaultProviderId)
    setEncrypted(list.encryptionAvailable)
    return list.providers
  }, [])

  const check = useCallback(async (id: string): Promise<void> => {
    setChecks((previous) => ({ ...previous, [id]: 'checking' }))
    const result = await window.memodillo.providers.check(id)
    setChecks((previous) => ({ ...previous, [id]: result }))
  }, [])

  useEffect(() => {
    void load().then((list) => list.forEach((provider) => void check(provider.id)))
  }, [load, check])

  const startEditing = (provider: ProviderConfig, fresh: boolean): void => {
    setDraft({ ...provider })
    setIsNew(fresh)
    setKeyInput(undefined)
    setError(null)
  }

  const save = async (): Promise<void> => {
    if (!draft) return
    if (!draft.name.trim()) {
      setError(t('Dai un nome al servizio.'))
      return
    }
    if ((draft.kind === 'ollama' || draft.kind === 'openai') && !/^https?:\/\/.+/.test(draft.baseUrl.trim())) {
      setError(t("L'indirizzo deve iniziare con http:// o https://"))
      return
    }
    try {
      await window.memodillo.providers.save(
        { ...draft, name: draft.name.trim(), baseUrl: draft.baseUrl.trim(), model: draft.model.trim() },
        keyInput
      )
      const id = draft.id
      setDraft(null)
      await load()
      onChanged()
      void check(id)
    } catch (caught) {
      setError((caught as Error).message)
    }
  }

  const remove = async (provider: ProviderView): Promise<void> => {
    if (!window.confirm(t('Eliminare "{name}"? La sua chiave API viene cancellata.', { name: provider.name }))) return
    try {
      await window.memodillo.providers.remove(provider.id)
      await load()
      onChanged()
    } catch (caught) {
      setError((caught as Error).message)
    }
  }

  const makeDefault = async (id: string): Promise<void> => {
    await window.memodillo.settings.set({ defaultProviderId: id })
    setDefaultId(id)
    onChanged()
  }

  const draftCheck = draft ? checks[draft.id] : undefined
  const draftModels = draftCheck && draftCheck !== 'checking' ? draftCheck.models : []

  return (
    <div className="card">
      <h2>{t('Riassunto — servizi')}</h2>
      <p className="faint" style={{ marginTop: 0 }}>
        {t('I servizi che possono scrivere il riassunto. Quello predefinito si usa per ogni nuova registrazione; prima di iniziare puoi sceglierne un altro. La trascrizione resta sempre in locale con whisper: cambia solo chi scrive il riassunto.')}
      </p>

      {providers.map((provider) => {
        const status = checks[provider.id]
        return (
          <div key={provider.id} className="model-row">
            <div className="model-row__body">
              <div className="model-row__name">
                {provider.name}
                {provider.id === defaultId && (
                  <span className="pill" style={{ marginLeft: 8 }}>
                    {t('predefinito')}
                  </span>
                )}
              </div>
              <div className="faint">
                {t(KIND_LABEL[provider.kind])}
                {provider.model ? ` · ${provider.model}` : ''}
                {provider.baseUrl && provider.kind !== 'anthropic' ? ` · ${provider.baseUrl}` : ''}
              </div>
              <div className="row row--wrap" style={{ marginTop: 6, gap: 6 }}>
                <span className="pill">
                  <span className={`dot ${provider.remote ? 'dot--warn' : 'dot--ok'}`} />
                  {provider.remote ? t('Invia la trascrizione a {destination}', { destination: provider.destination }) : t('In locale')}
                </span>
                <span className="pill">
                  <span
                    className={`dot ${status === 'checking' || !status ? 'dot--warn' : status.ok ? 'dot--ok' : 'dot--bad'}`}
                  />
                  {status === 'checking' || !status ? t('Verifica…') : status.detail}
                </span>
              </div>
              {provider.kind === 'ollama' && status && status !== 'checking' && status.canStart && (
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 8 }}
                  onClick={() =>
                    void window.memodillo.ollama
                      .start(provider.baseUrl)
                      .then(() => check(provider.id))
                      .catch((caught: Error) => setError(caught.message))
                  }
                >
                  {t('Avvia Ollama')}
                </button>
              )}
            </div>
            <div className="row row--wrap" style={{ gap: 6 }}>
              {provider.id !== defaultId && (
                <button type="button" className="btn btn--ghost" onClick={() => void makeDefault(provider.id)}>
                  {t('Usa come predefinito')}
                </button>
              )}
              <button type="button" className="btn btn--ghost" onClick={() => void check(provider.id)}>
                {t('Verifica')}
              </button>
              <button type="button" className="btn" onClick={() => startEditing(provider, false)}>
                {t('Modifica')}
              </button>
              {providers.length > 1 && (
                <button type="button" className="btn btn--ghost" onClick={() => void remove(provider)}>
                  {t('Elimina')}
                </button>
              )}
            </div>
          </div>
        )
      })}

      {!draft && (
        <>
          <h2 style={{ marginTop: 20 }}>{t('Aggiungi un servizio')}</h2>
          <div className="grid-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="btn"
                style={{ textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '10px 12px' }}
                onClick={() => startEditing({ id: crypto.randomUUID(), ...preset.make() }, true)}
              >
                <strong>{t(preset.label)}</strong>
                <br />
                <span className="faint">{t(preset.hint)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {draft && (
        <div className="card" style={{ marginTop: 18, marginBottom: 0 }}>
          <h2>
            {isNew ? t('Nuovo servizio') : t('Modifica "{name}"', { name: draft.name })} · {t(KIND_LABEL[draft.kind])}
          </h2>

          <label className="field">
            <span>{t('Nome, per riconoscerlo')}</span>
            <input
              type="text"
              value={draft.name}
              placeholder={t('es. Ollama del server in ufficio')}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>

          {(draft.kind === 'ollama' || draft.kind === 'openai') && (
            <label className="field">
              <span>{t('Indirizzo')}</span>
              <input
                type="text"
                value={draft.baseUrl}
                placeholder={draft.kind === 'ollama' ? 'http://192.168.1.20:11434' : 'https://example.com/v1'}
                onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              />
            </label>
          )}

          {needsKey(draft.kind) !== 'none' && (
            <label className="field">
              <span>
                {t('Chiave API')}{needsKey(draft.kind) === 'optional' ? t(' (se il servizio la richiede)') : ''}
              </span>
              <input
                type="password"
                autoComplete="off"
                value={keyInput ?? ''}
                placeholder={
                  !isNew && providers.find((provider) => provider.id === draft.id)?.hasApiKey
                    ? t('Salvata — scrivi qui per sostituirla')
                    : t('Incolla la chiave')
                }
                onChange={(event) => setKeyInput(event.target.value)}
              />
            </label>
          )}
          {needsKey(draft.kind) !== 'none' &&
            !isNew &&
            providers.find((provider) => provider.id === draft.id)?.hasApiKey && (
              <button
                type="button"
                className="link"
                style={{ marginBottom: 12 }}
                onClick={() => setKeyInput('')}
              >
                {t('Rimuovi la chiave salvata')}
              </button>
            )}
          {needsKey(draft.kind) !== 'none' && !encrypted && (
            <p className="banner banner--warn">
              {t("Su questo sistema non c'è un portachiavi disponibile (GNOME Keyring o KWallet): la chiave viene salvata senza cifratura, in un file leggibile solo dal tuo utente.")}
            </p>
          )}

          <label className="field">
            <span>{t('Modello')}</span>
            <input
              type="text"
              list={`models-${draft.id}`}
              value={draft.model}
              placeholder={
                draft.kind === 'claude-code'
                  ? t('opus, sonnet, haiku o il nome completo')
                  : draft.kind === 'openai' && draft.baseUrl.includes('openrouter')
                    ? t('es. anthropic/claude-sonnet-5.5 o qwen/qwen-2.5-72b-instruct')
                    : t('Nome del modello')
              }
              onChange={(event) => setDraft({ ...draft, model: event.target.value })}
            />
            <datalist id={`models-${draft.id}`}>
              {draftModels.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          </label>
          {!isNew && draftModels.length > 0 && (
            <p className="faint" style={{ marginTop: -6 }}>
              {t('{count} modelli disponibili: inizia a scrivere per filtrarli.', { count: draftModels.length })}
            </p>
          )}
          {isNew && (
            <p className="faint" style={{ marginTop: -6 }}>
              {t('Dopo il salvataggio Memodillo verifica il servizio e ti propone i modelli disponibili.')}
            </p>
          )}

          {draft.kind === 'claude-code' && (
            <label className="field">
              <span>{t('Percorso di "claude" (facoltativo)')}</span>
              <input
                type="text"
                value={draft.cliPath}
                placeholder={t('Cercato nel PATH')}
                onChange={(event) => setDraft({ ...draft, cliPath: event.target.value })}
              />
            </label>
          )}

          <label className="field">
            <span>{t('Finestra di contesto in token (facoltativo)')}</span>
            <input
              type="number"
              min={0}
              value={draft.contextLength || ''}
              placeholder={t('Automatica')}
              onChange={(event) => setDraft({ ...draft, contextLength: Number(event.target.value) || 0 })}
            />
          </label>

          {draft.kind !== 'ollama' || !/^https?:\/\/(127\.|localhost)/.test(draft.baseUrl) ? (
            <p className="banner banner--warn">
              {t('Con questo servizio la trascrizione completa della call e i tuoi appunti escono dal computer. Usalo solo se hai il consenso delle persone registrate e se le condizioni del servizio vanno bene per il contenuto delle tue call.')}
            </p>
          ) : null}

          {error && <p className="banner banner--error">{error}</p>}

          <div className="row row--wrap">
            <button type="button" className="btn btn--primary" onClick={() => void save()}>
              {t('Salva')}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setDraft(null)}>
              {t('Annulla')}
            </button>
          </div>
        </div>
      )}

      {!draft && error && <p className="banner banner--error" style={{ marginTop: 14 }}>{error}</p>}

      {providers.some((provider) => provider.kind === 'ollama') && (
        <>
          <h2 style={{ marginTop: 20 }}>{t('Scarica un modello Ollama')}</h2>
          <div className="row row--wrap">
            <select
              value={pullTarget || providers.find((provider) => provider.kind === 'ollama')?.id}
              onChange={(event) => setPullTarget(event.target.value)}
            >
              {providers
                .filter((provider) => provider.kind === 'ollama')
                .map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={pullModel}
              placeholder={t('es. qwen2.5:7b')}
              onChange={(event) => setPullModel(event.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!pullModel.trim() || Boolean(pull && !pull.done)}
              onClick={() => {
                const target =
                  providers.find((provider) => provider.id === pullTarget) ??
                  providers.find((provider) => provider.kind === 'ollama')
                if (!target) return
                void window.memodillo.ollama
                  .pull(target.baseUrl, pullModel.trim())
                  .then(() => check(target.id))
                  .catch((caught: Error) => setError(caught.message))
              }}
            >
              {t('Scarica')}
            </button>
          </div>
          <div className="row row--wrap" style={{ marginTop: 8, gap: 6 }}>
            {SUGGESTED_OLLAMA.map((name) => (
              <button key={name} type="button" className="btn btn--ghost" onClick={() => setPullModel(name)}>
                {name}
              </button>
            ))}
          </div>
          {pull && !pull.done && (
            <>
              <p className="faint" style={{ marginBottom: 4, marginTop: 12 }}>
                {pull.model}: {pull.status}
              </p>
              <div className="progress">
                <div
                  className="progress__fill"
                  style={{ width: `${pull.total > 0 ? Math.round((pull.completed / pull.total) * 100) : 0}%` }}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
