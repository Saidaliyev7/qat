import { state, If, For, Switch, Case, Default, Try } from 'qat'
export function A() { const u = state(0); return <If when={u()} fallback={<p>login</p>}><b>p</b></If> }
export function B() { const u = state(0); return [<h1>x</h1>, <If when={u()}><b>p</b></If>] }
export function C() { const u = state(0); const x = <If when={u()}><b>p</b></If>; return <div>{x}</div> }
export function D() { const m = state('a'); return <div><Switch on={m()}><Case value='a'>A</Case><Default>D</Default></Switch><Try fallback={(err, retry) => <p>{String(err())}</p>}><b>t</b></Try></div> }
