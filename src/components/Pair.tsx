import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Pair({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function create() {
    setBusy(true)
    const { error } = await supabase.rpc('create_couple')
    setBusy(false)
    if (error) setError(error.message)
    else onDone()
  }

  async function join(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('join_couple', { code })
    setBusy(false)
    if (error) setError(error.message)
    else onDone()
  }

  return (
    <main className="center-card">
      <div className="logo">♥</div>
      <h1>Connect with your partner</h1>
      <p className="muted">One of you starts a shared calendar. The other joins with the invite code.</p>
      <button className="primary" onClick={create} disabled={busy}>Start our calendar</button>
      <div className="divider"><span>or</span></div>
      <form onSubmit={join}>
        <input placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} required />
        <button disabled={busy}>Join with code</button>
      </form>
      {error && <p className="error">{error}</p>}
      <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
    </main>
  )
}
