import { addDays, endOfDay, max, min, startOfDay } from 'date-fns'
import type { CalEvent } from '../types'

export function eventsOnDay(events: CalEvent[], day: Date) {
  const s = startOfDay(day).getTime()
  const e = endOfDay(day).getTime()
  return events
    .filter((ev) => new Date(ev.starts_at).getTime() <= e && new Date(ev.ends_at).getTime() >= s)
    .sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.starts_at.localeCompare(b.starts_at))
}

/** Windows of at least `minMinutes` between dayStartHour and dayEndHour when nobody has anything. */
export function freeTogether(events: CalEvent[], day: Date, dayStartHour = 8, dayEndHour = 22, minMinutes = 60) {
  const winStart = new Date(startOfDay(day).getTime() + dayStartHour * 3600e3)
  const winEnd = new Date(startOfDay(day).getTime() + dayEndHour * 3600e3)
  const dayEvents = eventsOnDay(events, day)
  if (dayEvents.some((e) => e.all_day && e.kind !== 'activity')) return []
  const blocks = dayEvents
    .filter((e) => !e.all_day)
    .map((e) => [max([new Date(e.starts_at), winStart]), min([new Date(e.ends_at), winEnd])] as const)
    .filter(([a, b]) => a < b)
    .sort((a, b) => a[0].getTime() - b[0].getTime())
  const free: { start: Date; end: Date }[] = []
  let cursor = winStart
  for (const [a, b] of blocks) {
    if (a > cursor) free.push({ start: cursor, end: a })
    if (b > cursor) cursor = b
  }
  if (cursor < winEnd) free.push({ start: cursor, end: winEnd })
  return free.filter((f) => f.end.getTime() - f.start.getTime() >= minMinutes * 60e3)
}

export function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const offset = (first.getDay() + 6) % 7 // weeks start Monday
  const start = addDays(first, -offset)
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

export function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
