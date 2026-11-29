import { useMemo, useState } from 'react'
import { addMonths, format, isSameDay, isSameMonth, isToday, parseISO } from 'date-fns'
import type { CalEvent, Profile } from '../types'
import { KIND_LABEL } from '../types'
import { eventsOnDay, freeTogether, monthGrid } from '../lib/time'
import EventSheet from './EventSheet'
import Settings from './Settings'

interface Props {
  me: Profile
  partner: Profile | null
  events: CalEvent[]
  onChange: () => void
  onProfileChange: () => void
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function initialDate() {
  const q = new URLSearchParams(location.search).get('date')
  return q ? parseISO(q) : new Date()
}

export default function CalendarView({ me, partner, events, onChange, onProfileChange }: Props) {
  const [month, setMonth] = useState(initialDate)
  const [selected, setSelected] = useState(initialDate)
  const [editing, setEditing] = useState<CalEvent | 'new' | null>(null)
  const [newStart, setNewStart] = useState<Date | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [whoFilter, setWhoFilter] = useState<'all' | 'me' | 'partner'>('all')

  const people = useMemo(() => {
    const m = new Map<string, Profile>([[me.id, me]])
    if (partner) m.set(partner.id, partner)
    return m
  }, [me, partner])

  const visible = useMemo(
    () =>
      events.filter((e) =>
        whoFilter === 'all' ? true : whoFilter === 'me' ? e.owner_id === me.id || e.together : e.owner_id !== me.id || e.together,
      ),
    [events, whoFilter, me.id],
  )

  const days = monthGrid(month)
  const dayEvents = eventsOnDay(visible, selected)
  const free = freeTogether(events, selected)

  function colorOf(e: CalEvent) {
    return people.get(e.owner_id)?.color ?? '#999'
  }

  function openNew(start?: Date) {
    setNewStart(start ?? null)
    setEditing('new')
  }

  return (
    <div className="app">
      <header className="topbar">
        <button className="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <button className="month-title" onClick={() => { setMonth(new Date()); setSelected(new Date()) }}>
          {format(month, 'MMMM yyyy')}
        </button>
        <button className="icon" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        <button className="icon settings-btn" aria-label="Settings" onClick={() => setShowSettings(true)}>⚙</button>
      </header>

      <div className="legend">
        {(['all', 'me', 'partner'] as const).map((w) => (
          <button key={w} className={`chip ${whoFilter === w ? 'on' : ''}`} onClick={() => setWhoFilter(w)}>
            {w !== 'all' && (
              <span className="dot" style={{ background: w === 'me' ? me.color : partner?.color ?? '#ccc' }} />
            )}
            {w === 'all' ? 'Both' : w === 'me' ? me.display_name : partner?.display_name ?? 'Partner'}
          </button>
        ))}
      </div>

      <section className="grid">
        {WEEKDAYS.map((d) => <div key={d} className="wd">{d}</div>)}
        {days.map((d) => {
          const evs = eventsOnDay(visible, d)
          return (
            <button
              key={d.toISOString()}
              className={['cell', !isSameMonth(d, month) && 'out', isToday(d) && 'today', isSameDay(d, selected) && 'sel'].filter(Boolean).join(' ')}
              onClick={() => setSelected(d)}
            >
              <span className="num">{d.getDate()}</span>
              <span className="dots">
                {evs.slice(0, 4).map((e) => (
                  <span key={e.id} className={`dot ${e.together ? 'heart' : ''}`} style={{ background: e.together ? undefined : colorOf(e) }} />
                ))}
              </span>
            </button>
          )
        })}
      </section>

      <section className="agenda">
        <h2>{isToday(selected) ? 'Today' : format(selected, 'EEEE, MMM d')}</h2>

        {partner && (
          <div className="free">
            <span className="free-label">Free together</span>
            {free.length === 0 ? (
              <span className="muted small">No shared free time 8am–10pm</span>
            ) : (
              free.map((f) => (
                <button key={f.start.toISOString()} className="free-slot" onClick={() => openNew(f.start)}>
                  {format(f.start, 'h:mm a')} – {format(f.end, 'h:mm a')}
                </button>
              ))
            )}
          </div>
        )}

        {dayEvents.length === 0 && <p className="muted empty">Nothing planned.</p>}
        <ul className="events">
          {dayEvents.map((e) => {
            const owner = people.get(e.owner_id)
            return (
              <li key={e.id}>
                <button className={`event kind-${e.kind}`} onClick={() => setEditing(e)} style={{ ['--c' as string]: e.together ? 'var(--together)' : colorOf(e) }}>
                  <span className="time">
                    {e.all_day ? 'All day' : `${format(parseISO(e.starts_at), 'h:mm a')}`}
                    {!e.all_day && <small>{format(parseISO(e.ends_at), 'h:mm a')}</small>}
                  </span>
                  <span className="body">
                    <b>{e.together && '♥ '}{e.title}</b>
                    <small>
                      {KIND_LABEL[e.kind]} · {e.together ? 'Together' : owner?.display_name}
                      {e.location ? ` · ${e.location}` : ''}
                    </small>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <button className="fab" aria-label="Add event" onClick={() => openNew()}>+</button>

      {editing && (
        <EventSheet
          me={me}
          day={selected}
          start={newStart}
          event={editing === 'new' ? null : editing}
          canEdit={editing === 'new' || editing.owner_id === me.id || editing.together}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChange() }}
        />
      )}
      {showSettings && (
        <Settings me={me} partner={partner} onClose={() => setShowSettings(false)} onSaved={onProfileChange} />
      )}
    </div>
  )
}
