# design/

The visual source of truth for Phase 9b: the Claude Design project **"Qat frontend framework
identity"** (`f26d5fb6-eec8-430d-a267-f1ad39438ca7`), read through the `claude_design` MCP on
2026-10-23.

## Copied here, byte for byte

These are the files the code is generated from or ships. Each matches the project's listed size.

| File | Etag | What it is |
|---|---|---|
| `ui-tokens.js` | 1792742894831288 | light and dark tokens, the contrast pairs (`packages/ui/theme/tokens.css` is generated from it) |
| `code.js` | 1792741193102587 | the code-block tokenizer and its concept colours, the landing's samples |
| `examples.js` | 1792497319265462 | older samples (read only where a v2 page lacks something) |
| `svg/v2/*.svg` | 1792672869944764 | the mark, mono marks, the 16 px mark, favicons and the app icon (`packages/brand/`) |

The project serves each SVG with an added C2PA provenance block (`<metadata>`). The stored files
have no such block, so the copies here don't either.

## Read from the project, not copied

The pages are HTML of up to 75 KB: `UI Kit`, `UI Actions and Inputs`, `UI Data and Navigation`,
`UI Overlays and Feedback`, `UI Orders Page`, `Home v2`, `Docs v2`, `Code`, `Brand Mark v2`, and
`support.js`, their runtime. They are read from the project as each item is implemented, and the
etag each one had then is recorded here. Copying them through a model is not byte-exact, and a
page is a reference to implement, not a file the build uses. A Claude Design export can add them
here unchanged.

| Page | Etag when read | Used for |
|---|---|---|
| `UI Kit` | 1792742895722150 | B1: the type, space, radius, control, inset and motion scales (`packages/ui/theme/foundations.js`) |
| `Code` | 1792741194847005 | B1: the code palette, per mode |
| `Brand Mark v2` | 1792672861014017 | B1: the lockups, the app icons, the signal (`packages/brand/`) |

Superseded and not used: `Home`, `Docs`, `Components`, `Components v2`, `Design System`,
`Playground`, `CodeBlock`, `Brand Mark`, and `svg/*.svg` outside `v2/`.
