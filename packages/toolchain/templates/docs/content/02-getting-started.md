# Getting started

Run the site on your machine, with every edit shown as you save.

## Run it

```sh
npm install
npm run dev
```

Open the address it prints. Edit a file in `content/` and the page updates.

## Build it

```sh
npm run build
npm run preview
```

`npm run build` writes `dist/`: one HTML file per page, with hashed scripts and styles. Any static
host serves it as it is.

## Check it

```sh
npm run check
```

It reports problems in the code: zero means a pass. The CI workflow in `.github/workflows/ci.yml`
runs it on every push.
