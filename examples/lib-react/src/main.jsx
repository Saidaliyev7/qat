import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
// the library registers its elements: <qat-counter>, <qat-rating>, <qat-tag-list>
import 'qat-elements-fixture'

// React 19 sets a custom element's known properties as properties (numbers and arrays stay what
// they are) and listens to `on<event>` props with addEventListener.
function App() {
  const [count, setCount] = useState(3)
  const [stars, setStars] = useState(2)
  const [tags, setTags] = useState(['react', 'qat', 'elements'])
  return (
    <main>
      <h1>Qat elements in React</h1>
      <section>
        <qat-counter count={count} step={2} label="Items" onchange={(e) => setCount(e.detail)} />
        <p id="react-count">React has {count}</p>
        <button id="reset" onClick={() => setCount(0)}>
          Reset from React
        </button>
      </section>
      <section>
        <qat-rating value={stars} max={5} onrate={(e) => setStars(e.detail)} />
        <p id="react-stars">{stars} stars</p>
      </section>
      <section>
        <qat-tag-list tags={tags} onremove={(e) => setTags((t) => t.filter((x) => x !== e.detail))} />
        <p id="react-tags">{tags.join(', ')}</p>
        <button id="add" onClick={() => setTags((t) => [...t, 'new'])}>
          Add a tag
        </button>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
