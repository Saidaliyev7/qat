# Steps you can go back through

Category: routing

A three-step guide at `/guide/1`, `/guide/2` and `/guide/3`:

- each step shows an `<h1>` "Step <n>" and sets the document title to "Step <n> of 3"
- a link `data-testid="next"` to the next step (not on step 3) and a link `data-testid="prev"` to
  the previous step (not on step 1)
- a button `data-testid="back"` that goes back one entry in the browser history, exactly like the
  browser's Back button (from step 3 reached through step 2, it shows step 2; it is not a link to
  the previous step)
- an input `data-testid="note"` on each step, empty when the step is opened
- `/` shows an `<h1>` "Guide" and a link `data-testid="start"` to `/guide/1`
- `/guide/<anything else>` shows `data-testid="page-404"`
- The browser's Back and Forward buttons move through the steps visited, showing the right step and
  title each time. Nothing reloads the page.
