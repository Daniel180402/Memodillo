import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '@shared/i18n'
import type { ImportReport } from '@shared/types'

type Source = 'noteBro' | 'pieceOfPaper' | 'tasks'

const plural = (count: number, one: string, many: string): string | null =>
  count === 0 ? null : `${count} ${count === 1 ? one : many}`

function describe(report: ImportReport): string {
  const parts = [
    plural(report.recordings, t('registrazione'), t('registrazioni')),
    plural(report.pages, t('pagina'), t('pagine')),
    plural(report.tasks, t('task'), t('tasks|task')),
    plural(report.projects, t('progetto nuovo'), t('progetti nuovi'))
  ].filter(Boolean)
  const done = parts.length > 0 ? t('Importati: {v1}.', { v1: parts.join(', ') }) : t('Niente di nuovo da importare.')
  const skipped = report.skipped > 0 ? t(' Già presenti: {skipped}.', { skipped: report.skipped }) : ''
  const failed = report.failed.length > 0 ? t(' Non importati: {v1}.', { v1: report.failed.join(', ') }) : ''
  return done + skipped + failed
}

export function ImportCard({ onImported }: { onImported: () => void }): React.JSX.Element {
  const [sources, setSources] = useState({ noteBro: false, pieceOfPaper: false })
  const [busy, setBusy] = useState<Source | null>(null)
  const [messages, setMessages] = useState<Partial<Record<Source, { ok: boolean; text: string }>>>({})

  useEffect(() => {
    void window.memodillo.imports.sources().then(setSources)
  }, [])

  const run = async (source: Source): Promise<void> => {
    setBusy(source)
    try {
      const report = await window.memodillo.imports[source]()
      if (report) {
        setMessages((previous) => ({
          ...previous,
          [source]: { ok: report.failed.length === 0, text: describe(report) }
        }))
        onImported()
      }
    } catch (error) {
      setMessages((previous) => ({ ...previous, [source]: { ok: false, text: (error as Error).message } }))
    } finally {
      setBusy(null)
    }
  }

  const rows: Array<{ id: Source; name: string; detail: string; ready: boolean }> = [
    {
      id: 'noteBro',
      name: 'NoteBro',
      detail: sources.noteBro
        ? t('Registrazioni, cartelle, impostazioni e modelli scaricati. Le chiavi API vanno reinserite.')
        : t('Non trovato su questo computer.'),
      ready: sources.noteBro
    },
    {
      id: 'pieceOfPaper',
      name: 'Piece of Paper',
      detail: sources.pieceOfPaper ? t('Cartelle e pagine, nello stesso ordine.') : t('Non trovato su questo computer.'),
      ready: sources.pieceOfPaper
    },
    {
      id: 'tasks',
      name: t('Aspetta cosa dovevo Fare?'),
      detail: t('Esporta il JSON dalle sue Impostazioni, poi sceglilo qui.'),
      ready: true
    }
  ]

  return (
    <div className="card">
      <h2>{t('Importa dalle altre app')}</h2>
      <p className="faint" style={{ marginTop: 0 }}>
        {t('Tutto viene copiato: gli originali restano dove sono. Puoi ripeterlo senza creare doppioni.')}
      </p>
      {rows.map((row) => {
        const message = messages[row.id]
        return (
          <div key={row.id} className="flex items-center gap-4 border-t border-line py-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{row.name}</div>
              <div className="text-[12.5px] text-muted">{row.detail}</div>
              {message && (
                <div role="status" className={`mt-1 text-[12.5px] ${message.ok ? 'text-success' : 'text-danger'}`}>
                  {message.text}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn inline-flex items-center gap-2"
              disabled={!row.ready || busy !== null}
              onClick={() => void run(row.id)}
            >
              <Download size={14} />
              {busy === row.id ? t('Importazione…') : row.id === 'tasks' ? t('Scegli file…') : t('Importa')}
            </button>
          </div>
        )
      })}
    </div>
  )
}
