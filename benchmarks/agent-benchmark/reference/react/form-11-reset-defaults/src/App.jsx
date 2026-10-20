import { useState } from 'react'

const DEFAULTS = { name: 'Guest', theme: 'system', size: 16, notify: true }
const KEY = 'settings'

function loadSaved() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

export default function App() {
  const [s, setS] = useState(loadSaved)
  const set = (key) => (e) => setS((v) => ({ ...v, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  return (
    <main>
      <form onSubmit={(e) => (e.preventDefault(), localStorage.setItem(KEY, JSON.stringify(s)))}>
        <label htmlFor="display-name">Display name</label>
        <input id="display-name" data-testid="display-name" value={s.name} onChange={set('name')} />
        <label htmlFor="theme">Theme</label>
        <select id="theme" data-testid="theme" value={s.theme} onChange={set('theme')}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
        <label htmlFor="font-size">Font size</label>
        <input id="font-size" data-testid="font-size" type="number" min="12" max="24" value={s.size} onChange={set('size')} />
        <label>
          <input type="checkbox" data-testid="notify" checked={s.notify} onChange={set('notify')} /> Email notifications
        </label>
        <p data-testid="preview">
          {s.name} · {s.theme} · {s.size}px · notifications {s.notify ? 'on' : 'off'}
        </p>
        <button type="submit" data-testid="save">Save</button>
        <button type="button" data-testid="reset" onClick={() => setS(DEFAULTS)}>Reset to defaults</button>
      </form>
    </main>
  )
}
