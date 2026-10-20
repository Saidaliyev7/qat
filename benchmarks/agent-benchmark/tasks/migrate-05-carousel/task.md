# Migrate an image carousel

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<section class="carousel" data-testid="carousel" aria-roledescription="carousel" aria-label="Featured" tabindex="0">
  <div class="slides"></div>
  <button class="nav prev" data-testid="prev" aria-label="Previous slide">‹</button>
  <button class="nav next" data-testid="next" aria-label="Next slide">›</button>
  <div class="dots"></div>
  <p class="counter" data-testid="counter"></p>
  <button class="toggle" data-testid="toggle">Pause</button>
</section>
```

```css
.carousel { position: relative; max-width: 32rem; margin: 2rem auto; }
.slides { overflow: hidden; border-radius: 0.5rem; }
.slide { height: 14rem; display: grid; place-items: center; color: white; font-size: 1.5rem; border-radius: 0.5rem; }
.slide[hidden] { display: none; }
.nav { position: absolute; top: 6rem; font-size: 2rem; background: none; border: 0; color: white; cursor: pointer; }
.prev { left: 0.5rem; }
.next { right: 0.5rem; }
.dots { display: flex; justify-content: center; gap: 0.5rem; margin-top: 0.5rem; }
.dot { width: 0.75rem; height: 0.75rem; border-radius: 50%; border: 0; background: #ccc; cursor: pointer; }
.dot.active { background: #333; }
.counter { text-align: center; }
.toggle { display: block; margin: 0 auto; }
```

```js
const SLIDES = [
  { title: 'Mountains', color: '#4a7c59' },
  { title: 'Ocean', color: '#2b6cb0' },
  { title: 'Desert', color: '#c05621' },
  { title: 'Forest', color: '#276749' },
]
const DELAY = 5000 // autoplay: the next slide after 5 s

const root = document.querySelector('[data-testid="carousel"]')
const slidesEl = root.querySelector('.slides')
const dotsEl = root.querySelector('.dots')
const counter = root.querySelector('[data-testid="counter"]')
const toggle = root.querySelector('[data-testid="toggle"]')
let current = 0
let playing = true
let timer = null

const slides = SLIDES.map((s, i) => {
  const el = document.createElement('div')
  el.className = 'slide'
  el.dataset.testid = `slide-${i + 1}`
  el.setAttribute('role', 'group')
  el.setAttribute('aria-roledescription', 'slide')
  el.setAttribute('aria-label', `${i + 1} of ${SLIDES.length}`)
  el.style.background = s.color
  el.textContent = s.title
  slidesEl.appendChild(el)
  return el
})
const dots = SLIDES.map((s, i) => {
  const dot = document.createElement('button')
  dot.className = 'dot'
  dot.dataset.testid = `dot-${i + 1}`
  dot.setAttribute('aria-label', `Go to slide ${i + 1}`)
  dot.addEventListener('click', () => go(i))
  dotsEl.appendChild(dot)
  return dot
})

// every move (by hand or by autoplay) restarts the 5 s wait
function go(i) {
  current = (i + SLIDES.length) % SLIDES.length
  render()
  schedule()
}
function schedule() {
  clearTimeout(timer)
  if (playing) timer = setTimeout(() => go(current + 1), DELAY)
}
function render() {
  slides.forEach((el, i) => {
    el.hidden = i !== current
    el.classList.toggle('active', i === current)
  })
  dots.forEach((dot, i) => {
    dot.classList.toggle('active', i === current)
    if (i === current) dot.setAttribute('aria-current', 'true')
    else dot.removeAttribute('aria-current')
  })
  counter.textContent = `${current + 1} / ${SLIDES.length}`
  toggle.textContent = playing ? 'Pause' : 'Play'
  toggle.setAttribute('aria-pressed', String(!playing))
}

root.querySelector('[data-testid="prev"]').addEventListener('click', () => go(current - 1))
root.querySelector('[data-testid="next"]').addEventListener('click', () => go(current + 1))
root.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') go(current - 1)
  if (e.key === 'ArrowRight') go(current + 1)
})
toggle.addEventListener('click', () => {
  playing = !playing
  render()
  schedule()
})

render()
schedule()
```

In short: four slides `slide-1` … `slide-4`, only the current one shown (the others `hidden`) and
with the class `active`; `prev` / `next` wrap around; dots `dot-1` … `dot-4` go to their slide (the
current dot has the class `active` and `aria-current="true"`); `counter` reads "2 / 4";
ArrowLeft / ArrowRight on the focused carousel move too. Autoplay goes to the next slide 5 seconds
after the last move, by hand or automatic; `toggle` ("Pause" / "Play", `aria-pressed="true"` while
paused) stops and restarts it.
