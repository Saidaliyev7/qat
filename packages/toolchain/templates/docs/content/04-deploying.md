# Deploying

The build is a folder of files: `dist/`.

## Where to put it

Any static host serves `dist/` as it is: GitHub Pages, Netlify, Cloudflare Pages, an S3 bucket,
or nginx. Each page is its own `index.html` (`dist/writing/index.html`), and unknown addresses get
`dist/404.html`.

## Before you publish

1. Replace `public/favicon.svg` and the name in the top bar (`src/layouts/site.qx`).
2. Translate the interface: replace the `TODO`s in `locales/az.json`.
3. Run `npm run check` and `npm run build`.
