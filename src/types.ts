export type Kind = 'busy' | 'activity' | 'appointment'

export interface Profile {
  id: string
  display_name: string
  color: string
  couple_id: string | null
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
}

export const KIND_LABEL: Record<Kind, string> = {
  appointment: 'Appointment',
  activity: 'Activity',
  busy: 'Busy',
}
