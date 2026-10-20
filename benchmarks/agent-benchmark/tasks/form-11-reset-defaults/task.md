# Settings: save, and reset to defaults

Category: forms

On the home page (`/`), build a settings form with these fields and their **defaults**:

| label | element | `data-testid` | default |
|---|---|---|---|
| `Display name` | text input | `display-name` | `Guest` |
| `Theme` | `<select>` with the options `Light`, `Dark`, `System` (values `light`, `dark`, `system`) | `theme` | `system` |
| `Font size` | number input, 12 to 24 | `font-size` | `16` |
| `Email notifications` | checkbox | `notify` | checked |

- `data-testid="preview"` shows the current values, live, as `<display name> · <theme value> · <font size>px · notifications on` (or `off`), for example `Guest · system · 16px · notifications on`.
- a button `data-testid="save"` saves the current values in the browser's `localStorage` (under any key you like). When the page loads, saved values are shown instead of the defaults.
- a button `data-testid="reset"` with the text `Reset to defaults` puts every field back to its default (and the preview with it). It does not save: after a reload, the last saved values come back.
