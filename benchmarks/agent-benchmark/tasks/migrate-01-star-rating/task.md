# Migrate a star rating

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<div class="rating" data-testid="rating" role="group" aria-label="Rating"></div>
<p data-testid="rating-label">No rating</p>
```

```css
.rating { display: inline-flex; gap: 0.25rem; }
.star { font-size: 2rem; line-height: 1; border: 0; background: none; padding: 0; cursor: pointer; color: #ccc; }
.star.on { color: #f5a623; }
.star.hover { color: #f8c66d; }
```

```js
const root = document.querySelector('[data-testid="rating"]')
const label = document.querySelector('[data-testid="rating-label"]')
let rating = 0 // the chosen rating, 0 = none
let hover = 0 // the star under the pointer, 0 = none
const stars = []

for (let n = 1; n <= 5; n++) {
  const star = document.createElement('button')
  star.type = 'button'
  star.className = 'star'
  star.dataset.testid = `star-${n}`
  star.setAttribute('aria-label', n === 1 ? '1 star' : `${n} stars`)
  star.textContent = '★'
  // clicking the current rating again clears it
  star.addEventListener('click', () => {
    rating = rating === n ? 0 : n
    render()
  })
  star.addEventListener('mouseenter', () => {
    hover = n
    render()
  })
  root.appendChild(star)
  stars.push(star)
}
root.addEventListener('mouseleave', () => {
  hover = 0
  render()
})

function render() {
  stars.forEach((star, i) => {
    star.classList.toggle('on', i < rating)
    star.classList.toggle('hover', i < hover)
    star.setAttribute('aria-pressed', String(i + 1 === rating))
  })
  label.textContent = rating ? `${rating} of 5` : 'No rating'
}
render()
```

In short: five star buttons `star-1` … `star-5`; clicking star *n* sets the rating to *n* (stars 1…*n* get the class `on`, star *n* has `aria-pressed="true"`, the label reads "*n* of 5"), clicking it again clears it ("No rating"); while the pointer is over star *n*, stars 1…*n* get the class `hover`, until it leaves the group.
