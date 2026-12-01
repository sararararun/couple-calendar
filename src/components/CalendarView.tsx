import { useMemo, useState } from 'react'
import { addMonths, format, isBefore, isSameDay, isSameMonth, isToday, parseISO, startOfDay } from 'date-fns'
import type { CalEvent, Profile } from '../types'
import { KIND_LABEL } from '../types'
import { FREE_WINDOW_MINUTES, eventsOnDay, freeMinutes, freeTogether, monthGrid, upcomingFree } from '../lib/time'
import EventSheet from './EventSheet'
import Settings from './Settings'
import RosterImport, { RouteChain } from './RosterImport'
import SummarySheet from './SummarySheet'
import { monthSummary } from '../lib/summary'
import { DUTY_ICON, DUTY_LABEL, type DutyType } from '../lib/roster'
import { presetTimes, type Preset } from '../lib/presets'
import { supabase } from '../lib/supabase'

interface Props {
  me: Profile
  partner: Profile | null
  events: CalEvent[]
  onChange: () => void
  onProfileChange: () => void
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// The one duty icon shown in a month cell, most important first.
const DUTY_RANK: DutyType[] = ['flight', 'away', 'standby', 'training', 'office', 'leave', 'rest']
function mainDuty(evs: CalEvent[]) {
  return DUTY_RANK.find((t) => evs.some((e) => e.duty_type === t))
}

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
  const [showRoster, setShowRoster] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [undo, setUndo] = useState<{ id: string; label: string } | null>(null)
  const [quickError, setQuickError] = useState('')
  const [whoFilter, setWhoFilter] = useState<'all' | 'me' | 'partner'>('all')

  const people = useMemo(() => {
    const m = new Map<string, Profile>([[me.id, me]])
    if (partner) m.set(partner.id, partner)
    return m
  }, [me, partner])

  const visible = useMemo(
    () =>
      events.filter((e) =>
        // Crew duties (imported or picked by hand) stay out of Both unless shared or a pickup is asked; 💻 Work shows.
        whoFilter === 'all' ? !(e.duty_type && e.duty_type !== 'office' && !e.pickup && !e.together) : whoFilter === 'me' ? e.owner_id === me.id || e.together : e.owner_id !== me.id || e.together,
      ),
    [events, whoFilter, me.id],
  )

  const days = monthGrid(month)
  const dayEvents = eventsOnDay(visible, selected)
  const free = freeTogether(events, selected)

  // Both view = summary of shared free time.
  const summary = whoFilter === 'all' && Boolean(partner)
  const today = startOfDay(new Date())
  const freeByDay = useMemo(
    () => new Map(summary ? days.map((d) => [d.toDateString(), freeMinutes(events, d)] as const) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [summary, events, month],
  )
  const nextFree = useMemo(() => (summary ? upcomingFree(events, new Date()) : []), [summary, events])
  const fullDaysLeft = days.filter(
    (d) => isSameMonth(d, month) && !isBefore(d, today) && freeByDay.get(d.toDateString()) === FREE_WINDOW_MINUTES,
  ).length

  function colorOf(e: CalEvent) {
    return people.get(e.owner_id)?.color ?? '#999'
  }

  async function quickAdd(p: Preset) {
    setQuickError('')
    const { data, error } = await supabase
      .from('events')
      .insert({
        couple_id: me.couple_id, owner_id: me.id, title: p.title, kind: p.kind, duty_type: p.duty_type,
        together: false, all_day: false, remind_minutes: null, ...presetTimes(p, selected),
      })
      .select('id')
      .single()
    if (error) return setQuickError(error.message)
    onChange()
    setUndo({ id: data.id, label: `${p.duty_type ? DUTY_ICON[p.duty_type] + ' ' : ''}${p.title}` })
    window.setTimeout(() => setUndo((u) => (u?.id === data.id ? null : u)), 6000)
  }

  async function undoQuickAdd() {
    if (!undo) return
    await supabase.from('events').delete().eq('id', undo.id)
    setUndo(null)
    onChange()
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
        <button className="icon roster-btn" aria-label="Month summary" onClick={() => setShowSummary(true)}>📊</button>
        <button className="icon" aria-label="Import roster" onClick={() => setShowRoster(true)}>✈</button>
        <button className="icon" aria-label="Settings" onClick={() => setShowSettings(true)}>⚙</button>
      </header>

      <div className="legend">
        {(['all', 'me', 'partner'] as const).map((w) => (
          <button key={w} className={`chip ${whoFilter === w ? 'on' : ''}`} onClick={() => setWhoFilter(w)}>
            {w !== 'all' && (
              <span className="dot" style={{ background: w === 'me' ? me.color : partner?.color ?? '#ccc' }} />
            )}
            {w === 'all' ? '♥ Both' : w === 'me' ? me.display_name : partner?.display_name ?? 'Partner'}
          </button>
        ))}
      </div>

      <section className="grid">
        {WEEKDAYS.map((d) => <div key={d} className="wd">{d}</div>)}
        {days.map((d) => {
          const evs = eventsOnDay(visible, d)
          const duty = mainDuty(evs)
          const others = evs.filter((e) => !e.duty_type)
          const mins = summary && isSameMonth(d, month) && !isBefore(d, today) ? freeByDay.get(d.toDateString()) ?? 0 : null
          const full = mins === FREE_WINDOW_MINUTES
          return (
            <button
              key={d.toISOString()}
              className={['cell', !isSameMonth(d, month) && 'out', isToday(d) && 'today', isSameDay(d, selected) && 'sel', full && 'free-full'].filter(Boolean).join(' ')}
              style={mins != null ? { ['--f' as string]: mins / FREE_WINDOW_MINUTES } : undefined}
              onClick={() => setSelected(d)}
              aria-label={mins != null ? `${format(d, 'MMM d')}: ${full ? 'free all day together' : `${Math.floor(mins / 60)} hours free together`}` : undefined}
            >
              <span className="num">{d.getDate()}</span>
              {mins != null && mins >= 60 && <span className="free-hours">{full ? '♥' : `${Math.floor(mins / 60)}h`}</span>}
              <span className="dots">
                {duty && <span className={`cell-duty duty-${duty}`} title={DUTY_LABEL[duty]}>{DUTY_ICON[duty]}</span>}
                {others.slice(0, duty ? 2 : 4).map((e) => (
                  <span key={e.id} className={`dot ${e.together ? 'heart' : ''}`} style={{ background: e.together ? undefined : colorOf(e) }} />
                ))}
              </span>
            </button>
          )
        })}
      </section>

      {summary && (
        <section className="free-summary">
          <div className="free-summary-head">
            <b>Next free time together</b>
            <span className="muted small">
              {fullDaysLeft} free {fullDaysLeft === 1 ? 'day' : 'days'} left in {format(month, 'MMMM')}
            </span>
          </div>
          {nextFree.length === 0 ? (
            <p className="muted small">No shared gaps of 2 hours or more in the next 3 weeks.</p>
          ) : (
            <ul>
              {nextFree.slice(0, 5).map((f) => (
                <li key={f.start.toISOString()}>
                  <button onClick={() => { setSelected(f.start); setMonth(f.start); openNew(f.start) }}>
                    <span className="fs-day">
                      <small>{isToday(f.start) ? 'Today' : format(f.start, 'EEE')}</small>
                      <b>{format(f.start, 'd')}</b>
                    </span>
                    <span className="fs-time">{f.fullDay ? 'All day' : `${format(f.start, 'h:mm a')} – ${format(f.end, 'h:mm a')}`}</span>
                    <span className="fs-len">{f.fullDay ? '♥' : `${Math.round(f.minutes / 30) / 2}h`}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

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

        {(me.presets?.length ?? 0) > 0 && (
          <div className="quick-add">
            <span className="free-label">Quick add</span>
            {me.presets!.map((p) => (
              <button key={p.id} className={`quick-chip ${p.duty_type ? `duty-${p.duty_type}` : ''}`} onClick={() => quickAdd(p)}>
                {p.duty_type && <span aria-hidden>{DUTY_ICON[p.duty_type]}</span>} {p.title} <small>{p.start}–{p.end}</small>
              </button>
            ))}
          </div>
        )}
        {quickError && <p className="error">{quickError}</p>}

        {dayEvents.length === 0 && <p className="muted empty">Nothing planned.</p>}
        <ul className="events">
          {dayEvents.map((e) => {
            const owner = people.get(e.owner_id)
            return (
              <li key={e.id}>
                <button className={`event kind-${e.kind} ${e.duty_type ? `duty-${e.duty_type}` : ''}`} onClick={() => setEditing(e)} style={{ ['--c' as string]: e.together ? 'var(--together)' : colorOf(e) }}>
                  <span className="time">
                    {e.all_day ? 'All day' : `${format(parseISO(e.starts_at), 'h:mm a')}`}
                    {!e.all_day && <small>{format(parseISO(e.ends_at), 'h:mm a')}</small>}
                  </span>
                  <span className="body">
                    <b>
                      {e.duty_type && <span className="duty-icon-inline" aria-hidden>{DUTY_ICON[e.duty_type]} </span>}
                      {e.together && '♥ '}
                      {e.route ? <RouteChain route={e.route} /> : e.title}
                    </b>
                    <small>
                      {e.pickup && <span className="pickup-tag">🚗 Pickup {format(parseISO(e.ends_at), 'HH:mm')}</span>}
                      {e.duty_type ? DUTY_LABEL[e.duty_type] : KIND_LABEL[e.kind]} · {e.together ? 'Together' : owner?.display_name}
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

      {undo && (
        <div className="snackbar" role="status">
          <span>Added {undo.label}</span>
          <button className="link" onClick={undoQuickAdd}>Undo</button>
        </div>
      )}

      {editing && (
        <EventSheet
          me={me}
          partner={partner}
          ownerName={editing !== 'new' ? people.get(editing.owner_id)?.display_name : undefined}
          day={selected}
          start={newStart}
          event={editing === 'new' ? null : editing}
          canEdit={editing === 'new' || editing.owner_id === me.id || editing.together}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChange() }}
          onPresetSaved={onProfileChange}
        />
      )}
      {showSummary && (
        <SummarySheet
          me={me}
          partner={partner}
          events={events}
          month={month}
          personId={
            whoFilter === 'me' ? me.id
              : whoFilter === 'partner' && partner ? partner.id
              // Both: whoever worked more this month (usually the one with a roster).
              : partner && monthSummary(events, partner.id, month).workMinutes >= monthSummary(events, me.id, month).workMinutes ? partner.id
              : me.id
          }
          onClose={() => setShowSummary(false)}
        />
      )}
      {showRoster && <RosterImport onClose={() => setShowRoster(false)} onSaved={onChange} />}
      {showSettings && (
        <Settings me={me} partner={partner} onClose={() => setShowSettings(false)} onSaved={onProfileChange} />
      )}
    </div>
  )
}
