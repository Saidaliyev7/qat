# A slow page with a loading state

Category: routing

- `/` shows an `<h1>` "Home" and a link `data-testid="to-report"` to `/report`.
- `/report` shows an `<h1>` "Report" and the message from `GET /api/slow` (`{ message }`; the
  server takes about a second to answer) in `data-testid="report"`, and a link `data-testid="home"`
  to `/`.
- While the report's data is loading, `data-testid="loading"` is visible: right after the link is
  followed (within a fraction of a second, long before the data arrives), and also when `/report` is
  opened directly. It disappears when the message shows.
- Navigating between these pages must not reload the page (client-side routing).
