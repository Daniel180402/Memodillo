import { Dialog } from '@base-ui/react/dialog'
import { clsx, type ClassValue } from 'clsx'
import { ArrowLeft, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '@shared/i18n'
import { twMerge } from 'tailwind-merge'

export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes))
}

export function IconButton({
  label,
  onClick,
  children,
  className,
  disabled
}: {
  label: string
  onClick: () => void
  children: ReactNode
  className?: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex size-8 disabled:pointer-events-none disabled:opacity-35 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted transition-colors hover:bg-field hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
        className
      )}
    >
      {children}
    </button>
  )
}

/** Goes back, naming the place it leads to. */
export function BackButton({ to, onClick }: { to: string; onClick: () => void }): React.JSX.Element {
  const shortcut = /Mac/.test(navigator.platform) ? '⌥⌘←' : 'Alt+←'
  return (
    <button
      type="button"
      className="btn btn--ghost inline-flex items-center gap-1.5"
      aria-label={t('Torna a {to}', { to })}
      title={t('Torna a {to} ({shortcut})', { to, shortcut })}
      onClick={onClick}
    >
      <ArrowLeft size={15} className="shrink-0" />
      <span className="max-w-64 truncate">{to}</span>
    </button>
  )
}

/** A pill that can be pressed: filters and links between items. */
export function Chip({
  active = false,
  onClick,
  children,
  title
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  title?: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex max-w-72 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-raised px-3 py-1 text-[12.5px] text-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
        active && 'border-accent bg-accent-soft text-ink'
      )}
    >
      {children}
    </button>
  )
}

export function Modal({
  title,
  onClose,
  children
}: {
  title: string
  onClose: () => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] transition-opacity duration-150 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[86vh] w-[min(600px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-panel shadow-2xl transition-all duration-150 data-starting-style:scale-[0.98] data-starting-style:opacity-0">
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
            <Dialog.Title className="m-0 text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close
              aria-label={t('Chiudi')}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted hover:bg-field hover:text-ink"
            >
              <X size={16} />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto px-5 pt-1 pb-5">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
