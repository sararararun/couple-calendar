import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { currentSubscription, disablePush, enablePush, isStandalone, pushSupported } from '../lib/push'
import type { Profile } from '../types'

const COLORS = ['#e8577e', '#4f7cff', '#2bb39a', '#f59e0b', '#9b5de5', '#ef6f3c']

interface Props {
  me: Profile
  partner: Profile | null
  onClose: () => void
  onSaved: () => void
}

export default function Settings({ me, partner, onClose, onSaved }: Props) {
  const [name, setName] = useState(me.display_name)
  const [color, setColor] = useState(me.color)
  const [invite, setInvite] = useState('')
  const [pushOn, setPushOn] = useState(false)
  const [msg, setMsg] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const isIOS = /iPhone|iPad/.test(navigator.userAgent)

  useEffect(() => {
    supabase.from('couples').select('invite_code').single().then(({ data }) => setInvite(data?.invite_code ?? ''))
    currentSubscription().then((s) => setPushOn(Boolean(s)))
  }, [])

  async function removePreset(id: string) {
    const { error } = await supabase
      .from('profiles')
      .update({ presets: (me.presets ?? []).filter((p) => p.id !== id) })
      .eq('id', me.id)
    if (error) setMsg(error.message)
    else onSaved()
  }

  async function save() {
    const { error } = await supabase.from('profiles').update({ display_name: name.trim() || 'Me', color }).eq('id', me.id)
    if (error) setMsg(error.message)
    else { onSaved(); onClose() }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) setMsg(error.message)
    else { setNewPassword(''); setMsg('Password changed') }
  }

  async function togglePush() {
    setMsg('')
    try {
      if (pushOn) { await disablePush(); setPushOn(false) }
      else { await enablePush(me.id); setPushOn(true); setMsg('Notifications on') }
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Close</button>
          <b>Settings</b>
          <button className="link strong" onClick={save}>Save</button>
        </div>

        <label className="stack">
          <span className="muted small">Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="stack">
          <span className="muted small">Your color</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button key={c} aria-label={c} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>

        <div className="stack">
          <span className="muted small">Notifications</span>
          {isIOS && !isStandalone() ? (
            <p className="hint">On iPhone, tap Share ⎋ then <b>Add to Home Screen</b>. Open the app from your home screen to turn on notifications.</p>
          ) : pushSupported() ? (
            <button onClick={togglePush}>{pushOn ? 'Turn off notifications' : 'Turn on notifications'}</button>
          ) : (
            <p className="hint">This browser doesn't support push notifications.</p>
          )}
        </div>

        <div className="stack">
          <span className="muted small">Partner</span>
          {partner ? (
            <p><span className="dot" style={{ background: partner.color }} /> {partner.display_name} is connected</p>
          ) : (
            <p className="hint">Share this invite code with your partner: <b className="code">{invite}</b></p>
          )}
        </div>

        <div className="stack">
          <span className="muted small">Quick add</span>
          {(me.presets?.length ?? 0) === 0 ? (
            <p className="hint">When you create an event, tick ☆ Save as quick add. It then appears as a one-tap button under any day.</p>
          ) : (
            <ul className="preset-list">
              {me.presets!.map((p) => (
                <li key={p.id}>
                  <span>{p.title} <small className="muted">{p.start}–{p.end}</small></span>
                  <button className="link" aria-label={`Remove ${p.title}`} onClick={() => removePreset(p.id)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <form className="stack" onSubmit={changePassword}>
          <span className="muted small">Change password</span>
          <input type="password" minLength={8} required placeholder="New password (8+ characters)" autoComplete="new-password"
            value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          <button disabled={newPassword.length < 8}>Change password</button>
        </form>

        {msg && <p className="muted">{msg}</p>}
        <button className="danger" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
}
