# Migrate a tag input

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<form class="tag-form" data-testid="tag-form">
  <label for="tag-input">Tags</label>
  <div class="tags" data-testid="tags">
    <input id="tag-input" data-testid="tag-input" autocomplete="off" placeholder="Add a tag…" />
  </div>
  <input type="hidden" name="tags" data-testid="tags-value" />
  <p class="tag-count" data-testid="tag-count" aria-live="polite"></p>
</form>
```

```css
.tag-form { max-width: 30rem; margin: 2rem auto; }
.tags { display: flex; flex-wrap: wrap; gap: 0.25rem; padding: 0.25rem; border: 1px solid #ccc; border-radius: 0.25rem; }
.tags input { flex: 1; min-width: 8rem; border: 0; font: inherit; outline: none; }
.tag { display: inline-flex; align-items: center; gap: 0.25rem; padding: 0 0.5rem; background: #e6eefc; border-radius: 1rem; }
.tag-remove { border: 0; background: none; cursor: pointer; padding: 0; font: inherit; }
.tag-count { color: #666; font-size: 0.875rem; }
.tag-count.full { color: crimson; }
```

```js
const MAX = 5
const form = document.querySelector('[data-testid="tag-form"]')
const box = form.querySelector('[data-testid="tags"]')
const input = form.querySelector('[data-testid="tag-input"]')
const value = form.querySelector('[data-testid="tags-value"]')
const count = form.querySelector('[data-testid="tag-count"]')
let tags = ['javascript', 'css']

// a tag is trimmed and lower-cased; empty ones, duplicates and a sixth one are not added
function add(text) {
  const tag = text.trim().toLowerCase()
  if (tag && !tags.includes(tag) && tags.length < MAX) tags = [...tags, tag]
  input.value = '' // the input is emptied even when nothing was added
  render()
}
function remove(tag) {
  tags = tags.filter((t) => t !== tag)
  render()
  input.focus()
}

// Enter and "," add the text; Backspace in an empty input removes the last tag
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault()
    if (input.value.trim()) add(input.value)
  } else if (e.key === 'Backspace' && input.value === '' && tags.length) {
    remove(tags[tags.length - 1])
  }
})
form.addEventListener('submit', (e) => e.preventDefault())

function render() {
  box.querySelectorAll('.tag').forEach((el) => el.remove())
  for (const tag of tags) {
    const chip = document.createElement('span')
    chip.className = 'tag'
    chip.dataset.testid = 'tag'
    chip.textContent = tag
    const x = document.createElement('button')
    x.type = 'button'
    x.className = 'tag-remove'
    x.setAttribute('aria-label', `Remove ${tag}`)
    x.textContent = '×'
    x.addEventListener('click', () => remove(tag))
    chip.appendChild(x)
    box.insertBefore(chip, input)
  }
  value.value = tags.join(',')
  count.textContent = `${tags.length} / ${MAX}`
  count.classList.toggle('full', tags.length === MAX)
  input.placeholder = tags.length === MAX ? 'Maximum reached' : 'Add a tag…'
}
render()
```

In short: chips `data-testid="tag"` (the text and a `×` button labelled "Remove <tag>") stand before
the input `tag-input`; it starts with "javascript" and "css". Enter or "," adds the trimmed,
lower-cased text (not when empty, a duplicate, or past 5 tags; the input is emptied anyway);
Backspace in the empty input removes the last tag. `tags-value` holds the tags joined by commas,
`tag-count` reads "2 / 5" (class `full` at 5), and at 5 the input's placeholder is
"Maximum reached".
