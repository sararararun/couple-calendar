import { useState } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { supabase } from '../lib/supabase'
import { DUTY_ICON, DUTY_LABEL, airports, buildRosterEvents, rosterRange, type RawDuty, type RosterEvent } from '../lib/roster'

interface Props {
  onClose: () => void
  onSaved: () => void
}

type Step = 'pick' | 'reading' | 'review' | 'saving'

/** "15:20–03:05 +1" in the viewer's time zone. */
function timeRange(startIso: string, endIso: string) {
  const s = parseISO(startIso)
  const e = parseISO(endIso)
  const days = differenceInCalendarDays(e, s)
  return `${format(s, 'HH:mm')}–${format(e, 'HH:mm')}${days > 0 ? ` +${days}` : ''}`
}

/** Shrink a screenshot to max 1000px wide JPEG so uploads stay small. */
async function toJpeg(file: File) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 1000 / bmp.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg', 0.85)
  return { media_type: 'image/jpeg', data: url.split(',')[1], preview: url }
}

export function RouteChain({ route }: { route: string }) {
  const aps = airports(route)
  return (
    <span className="route-chain">
      {aps.map((a, i) => (
        <span key={i}>{i > 0 && <span className="route-sep">›</span>}{a}</span>
      ))}
    </span>
  )
}

export default function RosterImport({ onClose, onSaved }: Props) {
  const [step, setStep] = useState<Step>('pick')
  const [shots, setShots] = useState<{ media_type: string; data: string; preview: string }[]>([])
  const [events, setEvents] = useState<RosterEvent[]>([])
  const [error, setError] = useState('')

  async function addFiles(files: FileList | null) {
    if (!files) return
    setError('')
    const next = await Promise.all([...files].slice(0, 8 - shots.length).map(toJpeg))
    setShots((s) => [...s, ...next])
  }

  async function read() {
    setStep('reading')
    setError('')
    const { data, error } = await supabase.functions.invoke('parse-roster', {
      body: { images: shots.map(({ media_type, data }) => ({ media_type, data })) },
    })
    if (error || !data?.duties) {
      let msg = 'Could not read the screenshots. Check they show the Duties list, then try again.'
      try {
        const body = await (error as { context?: Response })?.context?.json()
        if (body?.error) msg = body.error
      } catch { /* keep default message */ }
      setError(msg)
      setStep('pick')
      return
    }
    const built = buildRosterEvents(data.duties as RawDuty[])
    if (built.length === 0) {
      setError('No duties found. Use screenshots of the Duties list view.')
      setStep('pick')
      return
    }
    setEvents(built)
    setStep('review')
  }

  async function save() {
    const chosen = events.filter((e) => e.include)
    const range = rosterRange(events)
    if (!range) return
    setStep('saving')
    const { error } = await supabase.rpc('apply_roster', {
      p_from: range.from,
      p_to: range.to,
      p_events: chosen.map(({ title, starts_at, ends_at, all_day, duty_type, duty_code, route }) => ({
        title, starts_at, ends_at, all_day, duty_type, duty_code, route,
      })),
    })
    if (error) {
      setError(error.message)
      setStep('review')
    } else {
      onSaved()
      onClose()
    }
  }

  const chosen = events.filter((e) => e.include).length
  const range = rosterRange(events)
  const days = events.reduce<Record<string, RosterEvent[]>>((acc, e) => {
    const k = format(parseISO(e.starts_at), 'yyyy-MM-dd')
    ;(acc[k] ??= []).push(e)
    return acc
  }, {})

  return (
    <div className="sheet-backdrop">
      <div className="sheet roster-sheet">
        <div className="sheet-head">
          <button className="link" onClick={onClose} disabled={step === 'saving'}>Cancel</button>
          <b>Import roster</b>
          <span />
        </div>

        {(step === 'pick' || step === 'reading') && (
          <>
            <p className="muted small roster-intro">
              Open the Duties list in the crew app and screenshot each page. Overlapping screenshots are fine.
            </p>
            <label className={`shot-drop ${shots.length ? 'has-shots' : ''}`}>
              <input type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} disabled={step === 'reading'} />
              {shots.length === 0 ? (
                <>
                  <span className="shot-drop-icon">✈</span>
                  <b>Choose screenshots</b>
                  <span className="muted small">Up to 8 at a time</span>
                </>
              ) : (
                <span className="shot-row">
                  {shots.map((s, i) => <img key={i} src={s.preview} alt={`Screenshot ${i + 1}`} />)}
                  {shots.length < 8 && <span className="shot-add">+</span>}
                </span>
              )}
            </label>
            {shots.length > 0 && step === 'pick' && (
              <button className="link" onClick={() => setShots([])}>Remove screenshots</button>
            )}
            {error && <p className="error">{error}</p>}
            <button className="primary" onClick={read} disabled={!shots.length || step === 'reading'}>
              {step === 'reading' ? `Reading ${shots.length} screenshot${shots.length > 1 ? 's' : ''}…` : 'Read roster'}
            </button>
          </>
        )}

        {(step === 'review' || step === 'saving') && range && (
          <>
            <p className="roster-summary">
              {events.length} duties, {format(parseISO(range.from), 'MMM d')} – {format(parseISO(range.to), 'MMM d')}.
              <span className="muted"> Untick anything that's wrong; you can edit duties later in the calendar.</span>
            </p>
            <div className="roster-days">
              {Object.entries(days).map(([day, list]) => (
                <section key={day} className="roster-day">
                  <div className="roster-date">
                    <span>{format(parseISO(day), 'EEE')}</span>
                    <b>{format(parseISO(day), 'd')}</b>
                  </div>
                  <ul>
                    {list.map((e) => (
                      <li key={e.key} className={`duty-row duty-${e.duty_type} ${e.include ? '' : 'off'}`}>
                        <span className="duty-icon" aria-hidden>{DUTY_ICON[e.duty_type]}</span>
                        <span className="duty-body">
                          <b>{e.route ? <RouteChain route={e.route} /> : e.title}</b>
                          <small>
                            {DUTY_LABEL[e.duty_type]}
                            {!e.all_day && ` · ${timeRange(e.starts_at, e.ends_at)}`}
                            {e.duty_type !== 'away' && !e.all_day && e.title !== e.duty_code.replace(/-1$/, '') && ` · ${e.duty_code}`}
                          </small>
                          {e.local_note && <small>{e.local_note}</small>}
                          {e.warning && <small className="duty-warn">{e.warning}</small>}
                        </span>
                        <input
                          type="checkbox"
                          aria-label={`Include ${e.title}`}
                          checked={e.include}
                          onChange={(ev) => setEvents((all) => all.map((x) => (x.key === e.key ? { ...x, include: ev.target.checked } : x)))}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            {error && <p className="error">{error}</p>}
            <div className="roster-footer">
              <p className="muted small">
                Times are in Bangkok time. Duties are added as Busy and stay out of the Both view; open one and turn on 🚗 Grab me
                to ask for a pickup. Importing again replaces these duties and keeps your pickups.
              </p>
              <button className="primary" onClick={save} disabled={step === 'saving' || chosen === 0}>
                {step === 'saving' ? 'Adding…' : `Add ${chosen} duties to calendar`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
