# Tabs kept in the URL

Category: routing

On the home page (`/`), build three tabs:

- three buttons with `role="tab"`: `data-testid="tab-overview"`, `data-testid="tab-specs"` and
  `data-testid="tab-reviews"`. The selected one has `aria-selected="true"`, the others
  `aria-selected="false"`.
- one panel `data-testid="panel"` (`role="tabpanel"`) whose text is the selected tab's name:
  "Overview", "Specs" or "Reviews".
- The selected tab lives in the URL's query string as `?tab=overview`, `?tab=specs` or
  `?tab=reviews`. Clicking a tab updates the URL without reloading the page; reloading keeps the
  tab; opening `/?tab=reviews` directly shows Reviews.
- Without a `tab` parameter, or with an unknown value, Overview is selected.
