# Migrate a temperature converter

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<form class="converter" data-testid="converter">
  <label>Celsius <input data-testid="celsius" inputmode="decimal" autocomplete="off" value="20" /></label>
  <span class="equals">=</span>
  <label>Fahrenheit <input data-testid="fahrenheit" inputmode="decimal" autocomplete="off" value="68" /></label>
  <p class="error" data-testid="error" role="alert" hidden></p>
</form>
```

```css
.converter { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 2rem; }
.converter input { width: 6rem; font: inherit; padding: 0.25rem; }
.converter input.invalid { border-color: crimson; outline-color: crimson; }
.equals { font-weight: bold; }
.error { flex-basis: 100%; color: crimson; margin: 0; }
```

```js
const form = document.querySelector('[data-testid="converter"]')
const celsius = form.querySelector('[data-testid="celsius"]')
const fahrenheit = form.querySelector('[data-testid="fahrenheit"]')
const error = form.querySelector('[data-testid="error"]')

// '' → null (empty), '1e2' → 100, 'abc' → NaN
const parse = (text) => (text.trim() === '' ? null : Number(text))
// at most one decimal: 98.60000000000001 → '98.6', 10 → '10'
const format = (n) => String(Math.round(n * 10) / 10)

// typing in one field rewrites the other one; the field being typed in is never rewritten
function link(from, to, convert, name) {
  from.addEventListener('input', () => {
    const n = parse(from.value)
    const bad = Number.isNaN(n)
    from.classList.toggle('invalid', bad)
    from.setAttribute('aria-invalid', String(bad))
    to.classList.remove('invalid')
    to.setAttribute('aria-invalid', 'false')
    error.hidden = !bad
    error.textContent = bad ? `${name} must be a number` : ''
    if (bad) return // the other field keeps its value
    to.value = n === null ? '' : format(convert(n))
  })
}
link(celsius, fahrenheit, (c) => (c * 9) / 5 + 32, 'Celsius')
link(fahrenheit, celsius, (f) => ((f - 32) * 5) / 9, 'Fahrenheit')
form.addEventListener('submit', (e) => e.preventDefault())
```

In short: two linked fields, `celsius` (20 at first) and `fahrenheit` (68). Typing in one rewrites
the other, rounded to one decimal; emptying one empties the other. Text that is not a number marks
the field being typed in (class `invalid`, `aria-invalid="true"`), shows `error`
("Celsius must be a number" / "Fahrenheit must be a number") and leaves the other field as it was.
