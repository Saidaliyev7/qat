# A page that moved

Category: routing

- `/` shows an `<h1>` "Home" and a link `data-testid="to-old"` to `/old`.
- `/new` shows an `<h1>` "The new page" and a link `data-testid="home"` to `/`.
- `/old` redirects to `/new`: the URL becomes `/new` and the new page shows. This holds when `/old`
  is opened directly and when the link is followed.
- The redirect replaces `/old` in the history: Back from `/new` goes to the page before `/old`
  (from `/`, following `to-old` then pressing Back shows Home again), never to `/old`.
- Navigating between these pages must not reload the page (client-side routing).
