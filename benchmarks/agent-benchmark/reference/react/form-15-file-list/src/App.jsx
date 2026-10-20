import { useRef, useState } from 'react'

const MAX = 1024 * 1024

export default function App() {
  const [files, setFiles] = useState([])
  const input = useRef(null)
  const accepted = files.filter((f) => f.size <= MAX)
  const rejected = files.filter((f) => f.size > MAX)
  const clear = () => {
    setFiles([])
    input.current.value = ''
  }
  return (
    <main>
      <label htmlFor="files">Attachments</label>
      <input id="files" ref={input} type="file" multiple data-testid="files" onChange={(e) => setFiles([...e.target.files])} />
      <p data-testid="file-count">{accepted.length === 0 ? 'No files selected' : `${accepted.length} file${accepted.length === 1 ? '' : 's'} selected`}</p>
      <ul data-testid="file-list">
        {accepted.map((f, i) => (
          <li key={i}>{f.name} ({Math.ceil(f.size / 1024)} KB)</li>
        ))}
      </ul>
      <ul data-testid="file-errors">
        {rejected.map((f, i) => (
          <li key={i}>{f.name} is larger than 1 MB</li>
        ))}
      </ul>
      <button data-testid="clear" onClick={clear}>Clear</button>
    </main>
  )
}
