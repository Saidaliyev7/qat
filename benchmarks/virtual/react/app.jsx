// The benchmark's page (Phase 11a A1), React 19 + TanStack Virtual (pinned): 100k rows in a 600 px
// scroller, filtered with useMemo, drawn by useVirtualizer. The same shell as ../qat/src/app.qx.
import { memo, useMemo, useRef, useState, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

const make = () => Array.from({ length: 100_000 }, (_, i) => ({ id: i, name: 'Customer ' + i, price: (i * 37) % 1000, status: i % 3 ? 'paid' : 'open' }))

const Row = memo(function Row({ row, index, start }) {
  return (
    <div className="row" role="row" tabIndex={-1} aria-rowindex={index + 1} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${start}px)` }}>
      <span className="c">{row.id}</span>
      <span className="c">{row.name}</span>
      <span className="c">{row.price}</span>
      <span className="c">{row.status}</span>
    </div>
  )
})

export default function App({ ssr = false }) {
  const [rows, setRows] = useState(make)
  const [q, setQ] = useState('')
  const shown = useMemo(() => rows.filter((r) => r.name.includes(q)), [rows, q])
  const scroller = useRef(null)
  const v = useVirtualizer({ count: shown.length, getScrollElement: () => scroller.current, estimateSize: () => 32, overscan: 4, initialRect: { width: 800, height: 600 } })
  useEffect(() => {
    globalThis.__jump = (i) => {
      v.scrollToIndex(i)
      requestAnimationFrame(() => scroller.current.querySelector(`[aria-rowindex="${i + 1}"]`)?.focus())
    }
    globalThis.__ready = true
  }, [v])
  const bump = () => setRows((rs) => rs.map((r, i) => (i === 10 ? { ...r, price: r.price + 1 } : r)))
  return (
    <main>
      <input className="filter" aria-label="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="bump" onClick={bump}>bump</button>
      <div ref={scroller} className="scroller" role="grid" aria-rowcount={shown.length}>
        <div className="body" style={{ height: v.getTotalSize() }}>
          {v.getVirtualItems().map((it) => <Row key={it.key} row={shown[it.index]} index={it.index} start={it.start} />)}
        </div>
      </div>
    </main>
  )
}

