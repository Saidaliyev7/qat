import { useRef, useState } from 'react'
import './App.css'

const MAX = 5

function TagInput() {
  const [tags, setTags] = useState(['javascript', 'css'])
  const [text, setText] = useState('')
  const inputRef = useRef(null)

  // a tag is trimmed and lower-cased; empty ones, duplicates and a sixth one are not added
  function add(raw) {
    const tag = raw.trim().toLowerCase()
    if (tag && !tags.includes(tag) && tags.length < MAX) setTags([...tags, tag])
    setText('') // the input is emptied even when nothing was added
  }
  function remove(tag) {
    setTags(tags.filter((t) => t !== tag))
    inputRef.current.focus()
  }

  // Enter and "," add the text; Backspace in an empty input removes the last tag
  function onKeyDown(e) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      if (text.trim()) add(text)
    } else if (e.key === 'Backspace' && text === '' && tags.length) {
      remove(tags[tags.length - 1])
    }
  }

  return (
    <form className="tag-form" data-testid="tag-form" onSubmit={(e) => e.preventDefault()}>
      <label htmlFor="tag-input">Tags</label>
      <div className="tags" data-testid="tags">
        {tags.map((tag) => (
          <span key={tag} className="tag" data-testid="tag">
            {tag}
            <button type="button" className="tag-remove" aria-label={`Remove ${tag}`} onClick={() => remove(tag)}>×</button>
          </span>
        ))}
        <input
          ref={inputRef}
          id="tag-input"
          data-testid="tag-input"
          autoComplete="off"
          placeholder={tags.length === MAX ? 'Maximum reached' : 'Add a tag…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <input type="hidden" name="tags" data-testid="tags-value" value={tags.join(',')} />
      <p className={tags.length === MAX ? 'tag-count full' : 'tag-count'} data-testid="tag-count" aria-live="polite">
        {tags.length} / {MAX}
      </p>
    </form>
  )
}

export default function App() {
  return <TagInput />
}
