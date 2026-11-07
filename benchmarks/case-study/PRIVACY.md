# The case study's measurements: privacy

The kit (`measure.mjs`) measures an app, never its users. What it reads, and what it does not:

**Read**

- **The app's build**, from the app's own directory: each route's chunks and their sizes.
- **The app's vitals rows**, from the app's own endpoint (`--endpoint`: a file, a path on the
  app's site, or a URL on its origin; another origin is refused). A row is a route pattern and
  four numbers (TTFB, LCP, CLS, INP): `@qatjs/vitals`' beacon has no identifier, no URL with its
  query, no user agent, no IP address, no time finer than the row's arrival. The kit keeps only
  p75 per route and the sample count.
- **The app's device counter** (`--devices`): an object of counts per device class (mobile,
  tablet, desktop, other). Any other key is refused, so a counter that holds rows, identifiers or
  anything per user cannot be read by the kit.
- **The public pages**, loaded by Lighthouse in a local Chrome, as any visitor would load them.

**Not read, not kept, not sent**

- Nothing per user or per visit leaves the app's own server: the kit keeps percentiles, counts
  and shares.
- No cookie, session, account or log is read.
- The kit sends nothing anywhere: no service of Qat's or of anyone else is contacted. What it writes
  (`results/<site>-<date>.json` and `.md`) stays on the machine that ran it, until its owner
  decides to publish it.

**Publishing.** A study is published only with the app owner's consent, with the numbers above
and nothing else. The app's name and URL appear only if the owner agrees; otherwise the study
names the kind of app and its size.
