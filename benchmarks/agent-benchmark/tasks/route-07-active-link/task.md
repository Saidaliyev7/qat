# Navigation that shows where you are

Category: routing

Every page shows the same navigation bar, a `<nav>` with three links: `data-testid="nav-home"` to
`/`, `data-testid="nav-about"` to `/about` and `data-testid="nav-team"` to `/team`.

- The pages: `/` shows an `<h1>` "Home", `/about` an `<h1>` "About", `/team` an `<h1>` "Team" and a
  link `data-testid="member-ada"` to `/team/ada`. `/team/<name>` shows the name in an `<h1>`.
- The link of the current section has the class `active` and the attribute `aria-current="page"`;
  the other links have neither.
- "Team" is the current section on `/team` and on every `/team/<name>`. "Home" is current only on
  `/` itself.
- Navigating between these pages must not reload the page (client-side routing).
