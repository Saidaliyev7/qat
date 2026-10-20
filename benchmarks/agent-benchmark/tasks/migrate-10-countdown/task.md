# Migrate a countdown timer

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<section class="countdown" data-testid="countdown">
  <label>Seconds <input type="number" min="1" data-testid="duration" value="90" /></label>
  <p class="display" data-testid="display" role="timer" aria-live="off"></p>
  <div class="controls">
    <button data-testid="start">Start</button>
    <button data-testid="pause">Pause</button>
    <button data-testid="reset">Reset</button>
  </div>
  <p class="done" data-testid="done" role="alert" hidden>Time's up!</p>
</section>
```

```css
.countdown { max-width: 20rem; margin: 2rem auto; text-align: center; }
.display { font-size: 3rem; font-variant-numeric: tabular-nums; margin: 1rem 0; }
.display.urgent { color: crimson; }
.controls { display: flex; gap: 0.5rem; justify-content: center; }
.done { font-weight: bold; color: crimson; }
```

```js
const root = document.querySelector('[data-testid="countdown"]')
const duration = root.querySelector('[data-testid="duration"]')
const display = root.querySelector('[data-testid="display"]')
const start = root.querySelector('[data-testid="start"]')
const pause = root.querySelector('[data-testid="pause"]')
const reset = root.querySelector('[data-testid="reset"]')
const done = root.querySelector('[data-testid="done"]')

const total = () => Math.max(1, Math.floor(Number(duration.value)) || 1)
let left = total() // seconds left
let timer = null // the interval while running

const pad = (n) => String(n).padStart(2, '0')

// one tick a second; at 0 it stops by itself
function tick() {
  left -= 1
  if (left <= 0) {
    left = 0
    stop()
  }
  render()
}
function stop() {
  clearInterval(timer)
  timer = null
}

start.addEventListener('click', () => {
  if (timer || left === 0) return
  timer = setInterval(tick, 1000)
  render()
})
pause.addEventListener('click', () => {
  stop()
  render()
})
reset.addEventListener('click', () => {
  stop()
  left = total()
  render()
})
// while stopped, changing the duration resets the countdown to it
duration.addEventListener('input', () => {
  if (timer) return
  left = total()
  render()
})

function render() {
  const running = timer !== null
  display.textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`
  display.classList.toggle('urgent', left > 0 && left <= 10)
  start.textContent = !running && left > 0 && left < total() ? 'Resume' : 'Start'
  start.disabled = running || left === 0
  pause.disabled = !running
  duration.disabled = running
  done.hidden = left !== 0
}
render()
```

In short: `display` shows the seconds left as "mm:ss" (90 → "01:30"). `start` counts down one
second at a time ("Resume" after a pause), `pause` stops, `reset` stops and goes back to
`duration`; changing `duration` while stopped resets the countdown to it. `start` is disabled while
running and at 0, `pause` while not running, `duration` while running. The last 10 seconds have the
class `urgent`; at 0 it stops and `done` ("Time's up!") is shown until a reset.
