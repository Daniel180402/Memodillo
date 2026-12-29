import { INTERFACE_LANGUAGES, type Language } from '@shared/i18n'
import { Modal } from './workspace/ui'

/** Asked once, at the first start, wherever the installer could not ask. */
export function LanguageDialog({ onChoose }: { onChoose: (language: Language) => void }): React.JSX.Element {
  return (
    <Modal title="Choose your language · Scegli la lingua" onClose={() => onChoose('en')}>
      <div className="grid grid-cols-2 gap-3 pt-2">
        {INTERFACE_LANGUAGES.map(({ id, label }) => (
          <button key={id} type="button" lang={id} className="btn justify-center py-4 text-[15px]" onClick={() => onChoose(id)}>
            {label}
          </button>
        ))}
      </div>
      <p className="mt-4 mb-0 text-[12.5px] text-muted">
        You can change it later in Settings. · Puoi cambiarla dopo nelle Impostazioni.
      </p>
    </Modal>
  )
}
