// Monthly work summary for one person: duty time from report to release, as imported or typed.
// A duty counts in the month (device local time) in which it starts, like crew rosters do.
import { airports, type DutyType } from './roster.ts'
import type { CalEvent } from '../types'

export interface FlightLine {
  id: string
  starts_at: string
  ends_at: string
  title: string
  route: string | null
  minutes: number
  sectors: number | null
}

export interface MonthSummary {
  workMinutes: number // flight + standby + training + office
  minutes: Record<'flight' | 'standby' | 'training' | 'office', number>
  flights: number
  sectors: number
  sectorsKnown: boolean
  leaveDays: number
  restDays: number
  layovers: number
  weeks: { start: Date; end: Date; minutes: number }[]
  flightList: FlightLine[]
}

const WORK: DutyType[] = ['flight', 'standby', 'training', 'office']
const mins = (e: CalEvent) => Math.max(0, (new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime()) / 60e3)

export function monthSummary(events: CalEvent[], ownerId: string, month: Date): MonthSummary {
  const from = new Date(month.getFullYear(), month.getMonth(), 1)
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  const mine = events
    .filter((e) => e.owner_id === ownerId && e.duty_type)
    .filter((e) => { const s = new Date(e.starts_at); return s >= from && s < to })
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  // Weeks start Monday; the first and last are clipped to the month.
  const weeks: MonthSummary['weeks'] = []
  for (let d = new Date(from); d < to; ) {
    const end = new Date(d)
    end.setDate(end.getDate() + (7 - ((d.getDay() + 6) % 7)))
    const clipped = end < to ? end : to
    weeks.push({ start: new Date(d), end: new Date(clipped.getTime() - 1), minutes: 0 })
    d = clipped
  }

  const out: MonthSummary = {
    workMinutes: 0, minutes: { flight: 0, standby: 0, training: 0, office: 0 },
    flights: 0, sectors: 0, sectorsKnown: true, leaveDays: 0, restDays: 0, layovers: 0, weeks, flightList: [],
  }
  for (const e of mine) {
    const t = e.duty_type!
    if (t === 'leave') { out.leaveDays++; continue }
    if (t === 'rest') { out.restDays++; continue }
    if (t === 'away') { out.layovers++; continue }
    if (!WORK.includes(t)) continue
    const m = mins(e)
    out.minutes[t as keyof MonthSummary['minutes']] += m
    out.workMinutes += m
    const s = new Date(e.starts_at)
    const w = weeks.find((wk) => s >= wk.start && s <= wk.end)
    if (w) w.minutes += m
    if (t === 'flight') {
      const aps = e.route ? airports(e.route) : []
      const sectors = aps.length >= 2 ? aps.length - 1 : null
      if (sectors === null) out.sectorsKnown = false
      out.flights++
      out.sectors += sectors ?? 0
      out.flightList.push({ id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title, route: e.route, minutes: m, sectors })
    }
  }
  return out
}

/** 3725 -> "62h 05m" */
export function hhmm(minutes: number) {
  const m = Math.round(minutes)
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}
