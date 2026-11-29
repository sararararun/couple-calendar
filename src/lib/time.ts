import { addDays, endOfDay, max, min, startOfDay } from 'date-fns'
import type { CalEvent } from '../types'
import { FREE_DUTIES } from './roster.ts'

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
  // Leave and rest days from the roster count as free time.
  const dayEvents = eventsOnDay(events, day).filter((e) => !(e.duty_type && FREE_DUTIES.includes(e.duty_type)))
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


/** Length of the 8:00–22:00 window that "free together" looks at, in minutes. */
export const FREE_WINDOW_MINUTES = 14 * 60

/** Minutes both people are free on `day` (between 8:00 and 22:00, any gap length). */
export function freeMinutes(events: CalEvent[], day: Date) {
  return freeTogether(events, day, 8, 22, 1).reduce((sum, f) => sum + (f.end.getTime() - f.start.getTime()) / 60e3, 0)
}

/** Upcoming shared free windows of at least `minMinutes`, starting now, over the next `days` days. */
export function upcomingFree(events: CalEvent[], now: Date, days = 21, minMinutes = 120) {
  const out: { start: Date; end: Date; minutes: number; fullDay: boolean }[] = []
  for (let i = 0; i < days; i++) {
    const day = addDays(startOfDay(now), i)
    const slots = freeTogether(events, day, 8, 22, 1)
    const total = slots.reduce((s, f) => s + (f.end.getTime() - f.start.getTime()) / 60e3, 0)
    for (const f of slots) {
      const start = f.start < now ? new Date(Math.ceil(now.getTime() / 1800e3) * 1800e3) : f.start
      const minutes = (f.end.getTime() - start.getTime()) / 60e3
      if (minutes >= minMinutes) out.push({ start, end: f.end, minutes, fullDay: i > 0 && total === FREE_WINDOW_MINUTES })
    }
  }
  return out
}
