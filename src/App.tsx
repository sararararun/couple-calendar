import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
import { registerSW } from './lib/push'
import type { CalEvent, Profile } from './types'
import Auth from './components/Auth'
import Pair from './components/Pair'
import CalendarView from './components/CalendarView'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Profile | null>(null)
  const [partner, setPartner] = useState<Profile | null>(null)
  const [events, setEvents] = useState<CalEvent[]>([])
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    registerSW()
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const loadProfiles = useCallback(async () => {
    if (!session) return
    const { data, error } = await supabase.from('profiles').select('*')
    setLoadError(error ? error.message : '')
    const rows = (data ?? []) as Profile[]
    setMe(rows.find((p) => p.id === session.user.id) ?? null)
    setPartner(rows.find((p) => p.id !== session.user.id) ?? null)
  }, [session])

  const loadEvents = useCallback(async () => {
    const { data } = await supabase.from('events').select('*').order('starts_at')
    setEvents((data ?? []) as CalEvent[])
  }, [])

  useEffect(() => {
    loadProfiles()
  }, [loadProfiles])

  useEffect(() => {
    if (!me?.couple_id) return
    loadEvents()
    const ch = supabase
      .channel('couple')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: `couple_id=eq.${me.couple_id}` }, loadEvents)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, loadProfiles)
      .subscribe()
    const onVisible = () => document.visibilityState === 'visible' && loadEvents()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      supabase.removeChannel(ch)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [me?.couple_id, loadEvents, loadProfiles])

  if (!configured) {
    return (
      <main className="center-card">
        <h1>Almost there</h1>
        <p>Copy <code>.env.example</code> to <code>.env</code> and fill in your Supabase URL and anon key.</p>
      </main>
    )
  }
  if (!ready) return null
  if (!session) return <Auth />
  if (!me) {
    return (
      <main className="center-card">
        {loadError ? (
          <>
            <p className="error">Couldn't load your profile: {loadError}</p>
            <button onClick={loadProfiles}>Try again</button>
            <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </>
        ) : (
          <p>Loading…</p>
        )}
      </main>
    )
  }
  if (!me.couple_id) return <Pair onDone={loadProfiles} />

  return (
    <CalendarView
      me={me}
      partner={partner}
      events={events}
      onChange={loadEvents}
      onProfileChange={loadProfiles}
    />
  )
}
