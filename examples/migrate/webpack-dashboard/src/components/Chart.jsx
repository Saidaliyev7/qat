export default function Chart({ points }) {
  const max = Math.max(1, ...points.map((p) => p.value))
  return (
    <ul className="chart">
      {points.map((p) => (
        <li key={p.label} style={{ height: `${(p.value / max) * 100}%` }} title={p.label} />
      ))}
    </ul>
  )
}
