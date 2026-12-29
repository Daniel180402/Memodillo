/** The screens visited, so going back leads where one came from. */
export interface Trail<T> {
  back: T[]
  forward: T[]
}

/** Old steps nobody will retrace. */
const LIMIT = 50

/** Leaving `from` for somewhere new. */
export function visit<T>(trail: Trail<T>, from: T, same: (a: T, b: T) => boolean): Trail<T> {
  const last = trail.back.at(-1)
  // Replaces the last step when it is the same place, to keep its latest scroll.
  const back = last !== undefined && same(last, from) ? trail.back.slice(0, -1) : trail.back
  return { back: [...back, from].slice(-LIMIT), forward: [] }
}

/**
 * One step along the trail, over places that no longer exist or are already on
 * show. `place` is null when there is nowhere to go. `keep` is false when the
 * current place is gone too, so nothing leads to it again.
 */
export function step<T>(
  trail: Trail<T>,
  direction: 'back' | 'forward',
  from: T,
  { same, exists, keep = true }: { same: (a: T, b: T) => boolean; exists: (place: T) => boolean; keep?: boolean }
): { trail: Trail<T>; place: T | null } {
  const ahead = [...trail[direction]]
  let place: T | null = null
  while (ahead.length > 0 && place === null) {
    const candidate = ahead.pop() as T
    if (exists(candidate) && !same(candidate, from)) place = candidate
  }
  const other = direction === 'back' ? 'forward' : 'back'
  const behind = keep && place !== null ? [...trail[other], from] : trail[other]
  return {
    trail: direction === 'back' ? { back: ahead, forward: behind } : { back: behind, forward: ahead },
    place
  }
}
