import { useState } from 'react'
import { addHours, addMinutes, format, setHours, startOfDay } from 'date-fns'
import { supabase } from '../lib/supabase'
import type { CalEvent, Kind, Profile } from '../types'
import { DUTY_ICON, DUTY_LABEL, airports, type DutyType } from '../lib/roster'
import { MAX_PRESETS, type Preset } from '../lib/presets'
import { KIND_LABEL } from '../types'

interface Props {
  me: Profile
  partner: Profile | null
  ownerName?: string
  day: Date
  start: Date | null
  event: CalEvent | null
  canEdit: boolean
  onClose: () => void
  onSaved: () => void
  onPresetSaved?: () => void
}

const REMINDERS = [
  { v: '', label: 'None' },
  { v: '0', label: 'At start' },
  { v: '15', label: '15 min' },
  { v: '60', label: '1 hour' },
  { v: '1440', label: '1 day' },
]

// Icons she can pick for a duty typed by hand ('away' and 'rest' come only from roster imports).
const DUTY_CHOICES: DutyType[] = ['flight', 'standby', 'training', 'leave', 'office']

const DURATIONS = [
  { m: 60, label: '1h' },
  { m: 120, label: '2h' },
  { m: 360, label: '6h' },
  { m: 480, label: '8h' },
]

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
const hm = (d: Date) => format(d, 'HH:mm')
const at = (date: string, time: string) => new Date(`${date}T${time}`)

export default function EventSheet({ me, partner, ownerName, day, start, event, canEdit, onClose, onSaved, onPresetSaved }: Props) {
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
  const [remind, setRemind] = useState(event?.remind_minutes != null ? String(event.remind_minutes) : '')
  const [duty, setDuty] = useState<DutyType | null>(event?.duty_type ?? null)
  const [asPreset, setAsPreset] = useState(false)
  const presetCount = me.presets?.length ?? 0
  const [pickup, setPickup] = useState(event?.pickup ?? false)
  const [pickupMinutes, setPickupMinutes] = useState<30 | 60>(event?.pickup_minutes ?? 60)
  const isOwner = !event || event.owner_id === me.id
  const partnerName = partner?.display_name ?? 'your partner'
  const endsAt = event ? new Date(event.ends_at) : null
  const routeAps = event?.route ? airports(event.route) : []
  const place = routeAps[routeAps.length - 1] ?? event?.location ?? ''
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function pickDuty(d: DutyType | null) {
    setDuty(d)
    if (d) {
      setKind('busy')
      setTogether(false)
    }
  }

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
      duty_type: duty,
      pickup: pickup && !allDay && duty === 'flight', // Grab me is for flights only
      pickup_minutes: pickupMinutes,
    }
    const { error } = event
      ? await supabase.from('events').update(row).eq('id', event.id)
      : await supabase.from('events').insert({ ...row, couple_id: me.couple_id, owner_id: me.id })
    if (!error && asPreset && !allDay) {
      const preset: Preset = { id: crypto.randomUUID(), title: title.trim(), duty_type: duty, kind, start: startTime, end: endTime }
      const same = (p: Preset) =>
        p.title.toLowerCase() === preset.title.toLowerCase() && p.duty_type === preset.duty_type && p.start === preset.start && p.end === preset.end
      const others = (me.presets ?? []).filter((p) => !same(p)) // saving the same preset again just moves it to the end
      const { error: pErr } = await supabase
        .from('profiles')
        .update({ presets: [...others, preset].slice(-MAX_PRESETS) })
        .eq('id', me.id)
      if (pErr) {
        setBusy(false)
        return setError(`Saved the event, but not the quick add: ${pErr.message}`)
      }
      onPresetSaved?.()
    }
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

        {event?.source === 'roster' && event.duty_type && (
          <p className="muted small duty-origin">
            {DUTY_ICON[event.duty_type]} From {isOwner ? 'your roster' : `${ownerName ?? 'your partner'}'s roster`}{event.duty_code ? ` · ${event.duty_code}` : ''}
            {isOwner && !event.pickup && !event.together && ' · only you see this in Both until you turn on Grab me'}
          </p>
        )}
        {!isOwner && event?.pickup && endsAt && (
          <div className="pickup-card">
            <b>🚗 {ownerName ?? 'Your partner'} asked you for a pickup</b>
            <span>Done {format(endsAt, 'EEE d MMM, HH:mm')}{place ? ` at ${place}` : ''}</span>
            <span className="muted small">You'll get a reminder {event.pickup_minutes === 30 ? '30 minutes' : '1 hour'} before.</span>
          </div>
        )}

        <fieldset disabled={!canEdit}>
          <input className="title-input" placeholder={kind === 'busy' ? 'e.g. Work shift' : 'e.g. Dinner at Nara'} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!event} required />

          <div className="stack">
            <span className="muted small">Icon</span>
            <div className="pills duty-pills" role="radiogroup" aria-label="Duty icon">
              <button type="button" role="radio" aria-checked={duty === null} className={duty === null ? 'on' : ''} onClick={() => pickDuty(null)}>None</button>
              {[...DUTY_CHOICES, ...(duty && !DUTY_CHOICES.includes(duty) ? [duty] : [])].map((d) => (
                <button type="button" role="radio" aria-checked={duty === d} aria-label={DUTY_LABEL[d]} title={DUTY_LABEL[d]} key={d}
                  className={`duty-icon-btn duty-${d} ${duty === d ? 'on' : ''}`} onClick={() => pickDuty(d)}>
                  <span aria-hidden>{DUTY_ICON[d]}</span>
                </button>
              ))}
            </div>
            {duty && !together && !pickup && (
              <span className="muted small">Shows under your name, not in ♥ Both, unless you tick ♥ Together.</span>
            )}
          </div>

          <div className="segmented">
            {(['activity', 'appointment', 'busy'] as Kind[]).map((k) => (
              <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => pickKind(k)}>{KIND_LABEL[k]}</button>
            ))}
          </div>

          {isOwner && !allDay && duty === 'flight' && (
            <div className={`grab ${pickup ? 'on' : ''}`}>
              <label className="row">
                <span>
                  🚗 Grab me
                  <small className="muted">Ask {partnerName} to pick you up when this ends</small>
                </span>
                <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />
              </label>
              {pickup && (
                <div className="pills grab-pills">
                  <span className="muted small">Remind {partnerName}</span>
                  {([30, 60] as const).map((m) => (
                    <button type="button" key={m} className={pickupMinutes === m ? 'on' : ''} onClick={() => setPickupMinutes(m)}>
                      {m === 30 ? '30 min' : '1 hour'} before
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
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
          {!event && !allDay && (
            <label className="row row-sub">
              <span>
                ☆ Save as quick add
                <small className="muted">{presetCount >= MAX_PRESETS ? `Replaces your oldest (max ${MAX_PRESETS})` : 'One tap to add this again on any day'}</small>
              </span>
              <input type="checkbox" checked={asPreset} onChange={(e) => setAsPreset(e.target.checked)} />
            </label>
          )}
          <input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
          <textarea placeholder="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>

        {error && <p className="error">{error}</p>}
        {event && canEdit && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
      </form>
    </div>
  )
}
