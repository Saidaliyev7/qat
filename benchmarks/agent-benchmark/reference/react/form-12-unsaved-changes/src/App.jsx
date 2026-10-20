import { useEffect, useState } from 'react'

export default function App() {
  const [saved, setSaved] = useState(null)
  const [values, setValues] = useState(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    let live = true
    fetch('/api/form/profile')
      .then((r) => r.json())
      .then((p) => live && (setSaved(p), setValues(p)))
    return () => {
      live = false
    }
  }, [])
  if (!values) return <p data-testid="loading">Loading…</p>

  const dirty = values.name !== saved.name || values.bio !== saved.bio
  const change = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const save = async (e) => {
    e.preventDefault()
    setSaving(true)
    const sent = { name: values.name, bio: values.bio }
    const res = await fetch('/api/form/profile', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) })
    setSaving(false)
    if (res.ok) (setSaved(sent), setStatus('Saved'))
  }
  return (
    <main>
      <form onSubmit={save}>
        <label htmlFor="name">Name</label>
        <input id="name" data-testid="name" value={values.name} onChange={change('name')} />
        <label htmlFor="bio">Bio</label>
        <textarea id="bio" data-testid="bio" value={values.bio} onChange={change('bio')} />
        {dirty && <p data-testid="dirty">Unsaved changes</p>}
        <button type="submit" data-testid="save" disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" data-testid="discard" disabled={!dirty} onClick={() => setValues(saved)}>Discard changes</button>
      </form>
      {status && <p data-testid="status">{status}</p>}
    </main>
  )
}
