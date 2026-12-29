/** Rules about tasks, shared by the interface and, later, by the reminders. */
import { getLanguage, msg } from './i18n'
import type { Task, TaskStatus } from './types'

export const TASK_STATUSES: Array<{ id: TaskStatus; label: string; hint: string }> = [
  { id: 'todo', label: msg('Da fare'), hint: msg('Tocca a te') },
  { id: 'doing', label: msg('In corso'), hint: msg('Ci stai lavorando') },
  { id: 'waiting', label: msg('In attesa'), hint: msg('Aspetti qualcun altro') },
  { id: 'done', label: msg('Fatto'), hint: msg('Chiusi') }
]

/** Days without news after which an open task counts as stuck. */
const STALE_DAYS: Record<Exclude<TaskStatus, 'done'>, number> = { todo: 5, doing: 5, waiting: 3 }

/** Whole calendar days between two moments, so "yesterday evening" is one day ago. */
export function calendarDays(from: number, to: number): number {
  const midnight = (value: number): number => {
    const date = new Date(value)
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  }
  return Math.max(0, Math.round((midnight(to) - midnight(from)) / 86_400_000))
}

export function idleDays(task: Task, now: number): number {
  return calendarDays(Math.max(task.lastActivityAt ?? 0, task.createdAt), now)
}

export function isStale(task: Task, now: number): boolean {
  return task.status !== 'done' && idleDays(task, now) >= STALE_DAYS[task.status]
}

/** "Risposta di Paolo sul deploy" is about "il deploy". */
const ARTICLES: Array<[string, string]> = [
  ["sull'", "l'"], ['sullo ', 'lo '], ['sulla ', 'la '], ['sulle ', 'le '], ['sugli ', 'gli '], ['sui ', 'i '], ['sul ', 'il '],
  ["all'", "l'"], ['allo ', 'lo '], ['alla ', 'la '], ['alle ', 'le '], ['agli ', 'gli '], ['ai ', 'i '], ['al ', 'il ']
]

/** "Reply from Paolo about the deploy" is about "the deploy". */
function englishReminder(title: string, name: string | undefined): string {
  if (!name) return `Hi, I'm writing about “${title}”: any news?`
  const words = title.split(' ')
  const start = `${words[0]} ${words[1]} ${name} `.toLowerCase()
  const asked = /^(reply|answer|response|news|feedback) from /.test(start) && title.toLowerCase().startsWith(start)
  const topic = asked ? /^(?:about|on|regarding) (.+)$/i.exec(title.slice(start.length))?.[1] : undefined
  return `Hi ${name}, I'm writing about ${topic ?? `“${title}”`}: any news?`
}

/** A short, kind message to paste in a chat to ask for news. */
export function reminderText(task: Pick<Task, 'title' | 'people'>): string {
  const title = task.title.trim()
  const name = task.people[0]
  if (getLanguage() === 'en') return englishReminder(title, name)
  if (!name) return `Ciao, ti scrivo per «${title}»: hai novità?`
  const prefix = `risposta di ${name} `.toLowerCase()
  if (title.toLowerCase().startsWith(prefix)) {
    const rest = title.slice(prefix.length)
    const match = ARTICLES.find(([preposition]) => rest.toLowerCase().startsWith(preposition))
    const topic = match ? rest.slice(match[0].length).trim() : ''
    if (match && topic) return `Ciao ${name}, ti scrivo per ${match[1]}${topic}: hai novità?`
  }
  return `Ciao ${name}, ti scrivo per «${title}»: hai novità?`
}
