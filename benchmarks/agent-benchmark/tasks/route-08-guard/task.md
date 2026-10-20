# A members-only page

Category: routing

Being "logged in" is a flag in `localStorage`: the key `loggedIn` with the value `"1"`.

- `/login` shows an `<h1>` "Login" and a checkbox `data-testid="logged-in"` (with a label "Logged
  in"). It is checked when `localStorage.loggedIn` is `"1"`. Checking it sets `localStorage.loggedIn`
  to `"1"`; unchecking it removes the key.
- `/dashboard` shows an `<h1>` "Dashboard", but only to a logged-in user. When the user is not
  logged in, going to `/dashboard` (by a link or by opening the URL) redirects to `/login`: the URL
  becomes `/login` and the dashboard is never shown.
- `/` shows an `<h1>` "Home". Every page (`/`, `/login`, `/dashboard`) has a link
  `data-testid="to-dashboard"` to `/dashboard` and a link `data-testid="to-login"` to `/login`.
- Navigating between these pages must not reload the page (client-side routing).
