/** A rolled-up armadillo: the shell, its bands, an eye and an ear. */
export function Logo({ size = 26 }: { size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" fill="var(--accent)" />
      <g fill="none" stroke="var(--bg)" strokeWidth="3.2" strokeLinecap="round" opacity="0.75">
        <path d="M22 9c-7 10-7 25 1 37" />
        <path d="M33 7c-7 11-6 25 2 35" />
        <path d="M44 10c-6 9-5 20 2 28" />
      </g>
      <path d="M57 40c-3 11-13 18-25 18-9 0-16-3-20-9 9-8 22-13 45-9z" fill="var(--text)" />
      <path d="M41 41c0-6 4-9 8-9 1 5 0 9-3 11z" fill="var(--text)" />
      <circle cx="42" cy="48" r="2.4" fill="var(--bg)" />
    </svg>
  )
}
