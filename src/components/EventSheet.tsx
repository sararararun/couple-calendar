import { useState } from 'react'
import { addHours, setHours, startOfDay } from 'date-fns'
import { supabase } from '../lib/supabase'
import { toLocalInput } from '../lib/time'
import type { CalEvent, Kind, Profile } from '../types'
import { KIND_LABEL } from '../types'

interface Props {
  me: Profile
  day: Date
  start: Date | null
  event: CalEvent | null
  canEdit: boolean
  onClose: () => void
  onSaved: () => void
}

const REMINDERS = [
  { v: '', label: 'No reminder' },
  { v: '0', label: 'At start' },
  { v: '15', label: '15 min before' },
  { v: '60', label: '1 hour before' },
  { v: '1440', label: '1 day before' },
]

export default function EventSheet({ me, day, start, event, canEdit, onClose, onSaved }: Props) {
  const defaultStart = start ?? setHours(startOfDay(day), 18)
  const [title, setTitle] = useState(event?.title ?? '')
  const [kind, setKind] = useState<Kind>(event?.kind ?? 'activity')
  const [together, setTogether] = useState(event?.together ?? true)
  const [allDay, setAllDay] = useState(event?.all_day ?? false)
  const [startsAt, setStartsAt] = useState(toLocalInput(event ? new Date(event.starts_at) : defaultStart))
  const [endsAt, setEndsAt] = useState(toLocalInput(event ? new Date(event.ends_at) : addHours(defaultStart, 1)))
  const [location, setLocation] = useState(event?.location ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [remind, setRemind] = useState(event?.remind_minutes != null ? String(event.remind_minutes) : '60')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function pickKind(k: Kind) {
    setKind(k)
    if (k === 'busy') setTogether(false)
    if (k === 'activity') setTogether(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    let s = new Date(startsAt)
    let en = new Date(endsAt)
    if (allDay) {
      s = startOfDay(s)
      en = new Date(startOfDay(en).getTime() + 86399e3)
    }
    if (en < s) return setError('End must be after start')
    setBusy(true)
    const row = {
      title: title.trim(),
      kind,
      together,
      all_day: allDay,
      starts_at: s.toISOString(),
      ends_at: en.toISOString(),
      location: location.trim() || null,
      notes: notes.trim() || null,
      remind_minutes: remind === '' ? null : Number(remind),
    }
    const { error } = event
      ? await supabase.from('events').update(row).eq('id', event.id)
      : await supabase.from('events').insert({ ...row, couple_id: me.couple_id, owner_id: me.id })
    setBusy(false)
    if (error) setError(error.message)
    else onSaved()
  }

  async function remove() {
    if (!event || !confirm(`Delete "${event.title}"?`)) return
    setBusy(true)
    const { error } = await supabase.from('events').delete().eq('id', event.id)
    setBusy(false)
    if (error) setError(error.message)
    else onSaved()
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-head">
          <button type="button" className="link" onClick={onClose}>Cancel</button>
          <b>{event ? (canEdit ? 'Edit' : 'Details') : 'New'}</b>
          {canEdit ? <button className="link strong" disabled={busy || !title.trim()}>Save</button> : <span />}
        </div>

        <fieldset disabled={!canEdit}>
          <input className="title-input" placeholder={kind === 'busy' ? 'e.g. Work shift' : 'e.g. Dinner at Nara'} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!event} required />

          <div className="segmented">
            {(['activity', 'appointment', 'busy'] as Kind[]).map((k) => (
              <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => pickKind(k)}>{KIND_LABEL[k]}</button>
            ))}
          </div>

          <label className="row">
            <span>♥ Together</span>
            <input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} />
          </label>
          <label className="row">
            <span>All day</span>
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          </label>
          <label className="row">
            <span>Starts</span>
            {allDay
              ? <input type="date" value={startsAt.slice(0, 10)} onChange={(e) => setStartsAt(e.target.value + 'T00:00')} />
              : <input type="datetime-local" value={startsAt} onChange={(e) => {
                  const diff = new Date(endsAt).getTime() - new Date(startsAt).getTime()
                  setStartsAt(e.target.value)
                  setEndsAt(toLocalInput(new Date(new Date(e.target.value).getTime() + Math.max(diff, 0))))
                }} />}
          </label>
          <label className="row">
            <span>Ends</span>
            {allDay
              ? <input type="date" value={endsAt.slice(0, 10)} onChange={(e) => setEndsAt(e.target.value + 'T00:00')} />
              : <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />}
          </label>
          <label className="row">
            <span>Remind</span>
            <select value={remind} onChange={(e) => setRemind(e.target.value)}>
              {REMINDERS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
            </select>
          </label>
          <input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
          <textarea placeholder="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>

        {error && <p className="error">{error}</p>}
        {event && canEdit && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
      </form>
    </div>
  )
}
