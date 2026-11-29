import { useState } from 'react'
import { addHours, addMinutes, format, setHours, startOfDay } from 'date-fns'
import { supabase } from '../lib/supabase'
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
  { v: '', label: 'None' },
  { v: '0', label: 'At start' },
  { v: '15', label: '15 min' },
  { v: '60', label: '1 hour' },
  { v: '1440', label: '1 day' },
]

const DURATIONS = [
  { m: 30, label: '30m' },
  { m: 60, label: '1h' },
  { m: 120, label: '2h' },
  { m: 180, label: '3h' },
]

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
const hm = (d: Date) => format(d, 'HH:mm')
const at = (date: string, time: string) => new Date(`${date}T${time}`)

export default function EventSheet({ me, day, start, event, canEdit, onClose, onSaved }: Props) {
  const defaultStart = start ?? setHours(startOfDay(day), 18)
  const [title, setTitle] = useState(event?.title ?? '')
  const [kind, setKind] = useState<Kind>(event?.kind ?? 'activity')
  const [together, setTogether] = useState(event?.together ?? true)
  const [allDay, setAllDay] = useState(event?.all_day ?? false)
  const initStart = event ? new Date(event.starts_at) : defaultStart
  const initEnd = event ? new Date(event.ends_at) : addHours(defaultStart, 1)
  const [date, setDate] = useState(ymd(initStart))
  const [endDate, setEndDate] = useState(ymd(initEnd))
  const [startTime, setStartTime] = useState(hm(initStart))
  const [endTime, setEndTime] = useState(hm(initEnd))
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
    let s: Date
    let en: Date
    if (allDay) {
      s = startOfDay(at(date, '00:00'))
      en = new Date(startOfDay(at(endDate < date ? date : endDate, '00:00')).getTime() + 86399e3)
    } else {
      s = at(date, startTime)
      en = at(date, endTime)
      if (en <= s) en = new Date(en.getTime() + 86400e3) // ends after midnight
    }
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

  function changeStart(t: string) {
    const mins = (at(date, endTime).getTime() - at(date, startTime).getTime()) / 60e3
    setStartTime(t)
    if (t) setEndTime(hm(addMinutes(at(date, t), mins > 0 ? mins : 60)))
  }

  const durationNow = (at(date, endTime).getTime() - at(date, startTime).getTime()) / 60e3

  return (
    <div className="sheet-backdrop">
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
            <span>{allDay ? 'From' : 'Date'}</span>
            <input type="date" value={date} required onChange={(e) => {
              const shift = at(endDate, '00:00').getTime() - at(date, '00:00').getTime()
              setDate(e.target.value)
              if (e.target.value) setEndDate(ymd(new Date(at(e.target.value, '00:00').getTime() + Math.max(shift, 0))))
            }} />
          </label>
          {allDay ? (
            <label className="row">
              <span>To</span>
              <input type="date" value={endDate} min={date} required onChange={(e) => setEndDate(e.target.value)} />
            </label>
          ) : (
            <>
              <div className="time-pair">
                <label>
                  <span className="muted small">Start</span>
                  <input type="time" value={startTime} required onChange={(e) => changeStart(e.target.value)} />
                </label>
                <span className="time-arrow">to</span>
                <label>
                  <span className="muted small">End</span>
                  <input type="time" value={endTime} required onChange={(e) => setEndTime(e.target.value)} />
                </label>
              </div>
              <div className="pills">
                {DURATIONS.map((d) => (
                  <button type="button" key={d.m} className={durationNow === d.m ? 'on' : ''}
                    onClick={() => setEndTime(hm(addMinutes(at(date, startTime), d.m)))}>
                    {d.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="stack">
            <span className="muted small">Remind me</span>
            <div className="pills">
              {REMINDERS.map((r) => (
                <button type="button" key={r.v} className={remind === r.v ? 'on' : ''} onClick={() => setRemind(r.v)}>{r.label}</button>
              ))}
            </div>
          </div>
          <input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
          <textarea placeholder="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>

        {error && <p className="error">{error}</p>}
        {event && canEdit && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
      </form>
    </div>
  )
}
