# Settings: a sidebar that stays

Category: routing

Build a settings section whose pages share one sidebar:

- `/settings/profile` and `/settings/account` are two pages shown next to the same sidebar. Each
  page's heading is an `<h1>`: "Profile" and "Account".
- The sidebar has a link `data-testid="nav-profile"` to `/settings/profile`, a link
  `data-testid="nav-account"` to `/settings/account`, and a counter: a button
  `data-testid="sidebar-inc"` that adds one to the number shown in `data-testid="sidebar-count"`
  (starting at 0).
- The sidebar stays mounted while you move between the settings pages: its count is kept when you
  go from one settings page to the other.
- Each page has its own counter: a button `data-testid="page-inc"` and the number
  `data-testid="page-count"` (starting at 0). It belongs to the page: it starts over at 0 whenever
  the page is opened again.
- `/` has a link `data-testid="to-settings"` to `/settings/profile`.
- Navigating between these pages must not reload the page (client-side routing).
