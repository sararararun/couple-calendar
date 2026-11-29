import type { DutyType } from './roster'
import type { Kind } from '../types'

/** A one-tap template for a routine event. Times are local "HH:MM". */
export interface Preset {
  id: string
  title: string
  duty_type: DutyType | null
  kind: Kind
  start: string
  end: string
}

export const MAX_PRESETS = 12

/** Start/end for a preset on `day`; an end before the start rolls to the next day. */
export function presetTimes(p: Preset, day: Date) {
  const [sh, sm] = p.start.split(':').map(Number)
  const [eh, em] = p.end.split(':').map(Number)
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh, sm)
  let end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), eh, em)
  if (end <= start) end = new Date(end.getTime() + 86400e3)
  return { starts_at: start.toISOString(), ends_at: end.toISOString() }
}
