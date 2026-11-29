import type { DutyType } from './lib/roster'

export type Kind = 'busy' | 'activity' | 'appointment' | 'work'

export interface Profile {
  id: string
  display_name: string
  color: string
  couple_id: string | null
  presets?: import('./lib/presets').Preset[]
}

export interface CalEvent {
  id: string
  couple_id: string
  owner_id: string
  title: string
  kind: Kind
  starts_at: string
  ends_at: string
  all_day: boolean
  together: boolean
  location: string | null
  notes: string | null
  remind_minutes: number | null
  duty_type: DutyType | null
  duty_code: string | null
  route: string | null
  source: 'manual' | 'roster'
  pickup: boolean
  pickup_minutes: 30 | 60
}

export const KIND_LABEL: Record<Kind, string> = {
  appointment: 'Appointment',
  activity: 'Activity',
  busy: 'Busy',
  work: 'Work',
}
