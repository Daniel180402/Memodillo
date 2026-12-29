import { useCallback, useEffect, useState } from 'react'
import './armadillo.css'

type Gesture = 'wave' | 'blink' | 'ears'

/** How long each gesture lasts, matching armadillo.css. */
const LASTS: Record<Gesture, number> = { wave: 2400, blink: 260, ears: 900 }
/** Quiet time between one gesture and the next. */
const REST_MS = { min: 4000, max: 9000 }

/** Mostly blinks; a wave now and then. */
function pick(): Gesture {
  const chance = Math.random()
  return chance < 0.65 ? 'blink' : chance < 0.88 ? 'ears' : 'wave'
}

/**
 * The house armadillo. It waves when it appears and when pointed at, and
 * otherwise just breathes and blinks. With reduced motion it stands still.
 */
export function Armadillo({ size = 76 }: { size?: number }): React.JSX.Element {
  const [gesture, setGesture] = useState<Gesture | null>('wave')

  useEffect(() => {
    const pause = gesture ? LASTS[gesture] : REST_MS.min + Math.random() * (REST_MS.max - REST_MS.min)
    const timer = setTimeout(() => setGesture(gesture ? null : pick()), pause)
    return () => clearTimeout(timer)
  }, [gesture])

  const wave = useCallback(() => setGesture('wave'), [])

  return (
    <svg
      className={`armadillo${gesture ? ` armadillo--${gesture}` : ''}`}
      width={size * 1.1}
      height={size}
      viewBox="0 0 132 120"
      aria-hidden="true"
      onMouseEnter={wave}
    >
      <g strokeLinecap="round" strokeLinejoin="round">
        <path d="M30 96c-10 5-19 3-24-4" fill="none" stroke="#b9683a" strokeWidth="7" />

        <ellipse cx="48" cy="72" rx="33" ry="36" fill="#d98a57" />
        <g fill="none" stroke="#8f4a26" strokeWidth="3.4">
          <path d="M31 43c-9 16-9 41 1 58" />
          <path d="M41 38c-9 18-9 48 1 68" />
        </g>

        <ellipse cx="47" cy="108" rx="11" ry="6" fill="#b9683a" />
        <ellipse cx="72" cy="108" rx="11" ry="6" fill="#b9683a" />
        <ellipse cx="61" cy="80" rx="23" ry="27" fill="#f6e3cd" />
        <path d="M49 74c-3 7 0 13 7 14" fill="none" stroke="#c97a48" strokeWidth="7" />

        <g className="armadillo__arm">
          <path d="M79 76c15 3 29-6 36-22" fill="none" stroke="#c97a48" strokeWidth="7.5" />
          <circle cx="116" cy="51" r="6" fill="#c97a48" />
          <path d="M112 46l-2-4M116.5 44.5v-4.5M121 47l3-3.5" fill="none" stroke="#c97a48" strokeWidth="3.6" />
        </g>

        <g className="armadillo__ear armadillo__ear--left">
          <ellipse cx="48" cy="15" rx="6.5" ry="12.5" transform="rotate(-16 48 15)" fill="#c97a48" />
          <ellipse cx="48.4" cy="16.5" rx="3.2" ry="8.2" transform="rotate(-16 48 16)" fill="#f2b8a0" />
        </g>
        <g className="armadillo__ear armadillo__ear--right">
          <ellipse cx="71" cy="14" rx="6.5" ry="12.5" transform="rotate(14 71 14)" fill="#c97a48" />
          <ellipse cx="70.6" cy="15.5" rx="3.2" ry="8.2" transform="rotate(14 71 15)" fill="#f2b8a0" />
        </g>

        <path d="M37 40c0-13 10-21 23-21 14 0 22 8 24 18 8 1 15 4 15 9 0 6-9 10-19 11-5 4-12 6-20 6-14 0-23-9-23-23z" fill="#f6e3cd" />
        <path d="M37 40c0-13 10-21 23-21 9 0 16 3 20 9-13-3-30 0-43 12z" fill="#d98a57" />
        <path d="M52 21c-3 3-5 7-5 11M65 19.5c-2 3-3 5-3 8" fill="none" stroke="#8f4a26" strokeWidth="2.6" />

        <g className="armadillo__eyes" fill="#2b1d15">
          <ellipse cx="58" cy="40" rx="3.4" ry="4.2" />
          <ellipse cx="76" cy="39" rx="3.2" ry="4" />
          <circle cx="59.2" cy="38.4" r="1.2" fill="#fff" />
          <circle cx="77.1" cy="37.5" r="1.1" fill="#fff" />
        </g>
        <ellipse cx="53" cy="49" rx="4.2" ry="2.6" fill="#f2a98c" opacity=".75" />
        <ellipse cx="97" cy="44" rx="3.8" ry="3.2" fill="#2b1d15" />
        <path d="M69 51c4 4 11 4 16-.5" fill="none" stroke="#2b1d15" strokeWidth="2.2" />
      </g>
    </svg>
  )
}
