import { useMemo, useState } from 'react'
import { addMonths, format, parseISO } from 'date-fns'
import type { CalEvent, Profile } from '../types'
import { DUTY_ICON } from '../lib/roster'
import { hhmm, monthSummary } from '../lib/summary'
import { RouteChain } from './RosterImport'

interface Props {
  me: Profile
  partner: Profile | null
  events: CalEvent[]
  month: Date
  personId: string
  onClose: () => void
}

const PARTS = [
  { key: 'flight', label: 'Flight' },
  { key: 'standby', label: 'Standby' },
  { key: 'training', label: 'Training' },
  { key: 'office', label: 'Work' },
] as const

export default function SummarySheet({ me, partner, events, month: initialMonth, personId, onClose }: Props) {
  const [month, setMonth] = useState(initialMonth)
  const [who, setWho] = useState(personId)
  const people = [me, ...(partner ? [partner] : [])]
  const s = useMemo(() => monthSummary(events, who, month), [events, who, month])
  const maxWeek = Math.max(60, ...s.weeks.map((w) => w.minutes))
  const empty = s.workMinutes === 0 && s.leaveDays + s.restDays + s.layovers === 0

  return (
    <div className="sheet-backdrop">
      <div className="sheet summary-sheet">
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Close</button>
          <b>Month summary</b>
          <span />
        </div>

        <div className="summary-nav">
          <button className="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
          <b>{format(month, 'MMMM yyyy')}</b>
          <button className="icon" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        </div>
        {people.length > 1 && (
          <div className="legend summary-people">
            {people.map((p) => (
              <button key={p.id} className={`chip ${who === p.id ? 'on' : ''}`} onClick={() => setWho(p.id)}>
                <span className="dot" style={{ background: p.color }} /> {p.display_name}
              </button>
            ))}
          </div>
        )}

        {empty ? (
          <p className="hint">
            No duties in {format(month, 'MMMM')}. Import a roster with ✈, or give events an icon (✈ ⏱ 📘 💻) so they count here.
          </p>
        ) : (
          <>
            <section className="summary-hero">
              <span className="summary-total">{hhmm(s.workMinutes)}</span>
              <span className="muted small">Duty time, report to release</span>
              {s.workMinutes > 0 && (
                <div className="summary-bar" role="img" aria-label="Split by duty type">
                  {PARTS.filter((p) => s.minutes[p.key] > 0).map((p) => (
                    <span key={p.key} className={`duty-${p.key}`} style={{ flexGrow: s.minutes[p.key] }} />
                  ))}
                </div>
              )}
            </section>

            <div className="summary-stats">
              {PARTS.filter((p) => p.key !== 'office' || s.minutes.office > 0).map((p) => (
                <div key={p.key} className={`stat duty-${p.key}`}>
                  <span className="stat-label"><span aria-hidden>{DUTY_ICON[p.key]}</span> {p.label}</span>
                  <b>{hhmm(s.minutes[p.key])}</b>
                </div>
              ))}
              <div className="stat">
                <span className="stat-label">Flights</span>
                <b>{s.flights}</b>
              </div>
              <div className="stat">
                <span className="stat-label">Sectors</span>
                <b>{s.sectors}{s.sectorsKnown ? '' : '+'}</b>
              </div>
              <div className="stat duty-away">
                <span className="stat-label"><span aria-hidden>🏨</span> Layovers</span>
                <b>{s.layovers}</b>
              </div>
              <div className="stat duty-leave">
                <span className="stat-label"><span aria-hidden>🌴</span> Leave / rest</span>
                <b>{s.leaveDays} / {s.restDays} days</b>
              </div>
            </div>
            {!s.sectorsKnown && <p className="muted small summary-note">+ some flight routes were cut off in the roster, so sectors are at least this.</p>}

            <section>
              <h3 className="summary-h">By week</h3>
              <ul className="summary-weeks">
                {s.weeks.map((w) => (
                  <li key={w.start.toISOString()}>
                    <span className="muted small">{format(w.start, 'MMM d')}–{format(w.end, 'd')}</span>
                    <span className="week-track"><span style={{ width: `${(w.minutes / maxWeek) * 100}%` }} /></span>
                    <b>{w.minutes ? hhmm(w.minutes) : '—'}</b>
                  </li>
                ))}
              </ul>
            </section>

            {s.flightList.length > 0 && (
              <section>
                <h3 className="summary-h">Flights</h3>
                <ul className="summary-flights">
                  {s.flightList.map((f) => (
                    <li key={f.id}>
                      <span className="fs-day">
                        <small>{format(parseISO(f.starts_at), 'EEE')}</small>
                        <b>{format(parseISO(f.starts_at), 'd')}</b>
                      </span>
                      <span className="sf-body">
                        <b>{f.route ? <RouteChain route={f.route} /> : f.title}</b>
                        <small className="muted">{format(parseISO(f.starts_at), 'HH:mm')}–{format(parseISO(f.ends_at), 'HH:mm')}</small>
                      </span>
                      <b className="sf-len">{hhmm(f.minutes)}</b>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
