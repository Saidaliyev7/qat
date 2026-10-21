import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import Chart from '@components/Chart'
import Logo from './logo.svg'

export default function App() {
  const [points, setPoints] = useState([])
  useEffect(() => {
    fetch(`${process.env.API_URL}/api/points`)
      .then((r) => r.json())
      .then(setPoints)
  }, [])
  return (
    <main className="dashboard">
      <header>
        <Logo width={24} /> Dashboard <small>v{__APP_VERSION__}</small>
      </header>
      <p>Updated {format(new Date(), 'PP')}</p>
      <Chart points={points} />
    </main>
  )
}
