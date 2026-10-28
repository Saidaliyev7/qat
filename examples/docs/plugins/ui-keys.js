// The keys each qat/ui page lists: [keys, what they do], by folder. Read at build only (plugins/docs.js):
// the pages carry them as content, the site's code does not.

/** @type {Record<string, [string, string][]>} */
export const KEYS = {
  button: [['Enter, Space', 'activate (held back while loading)']],
  link: [['Enter', 'follow']],
  segmented: [['← → ↑ ↓', 'move and choose'], ['Home, End', 'the first, the last'], ['Tab', 'one stop for the group']],
  toggle: [['Space, Enter', 'switch']],
  input: [['↑ ↓', 'step a NumberField (the browser’s own)'], ['Esc', 'clear a SearchField (the browser’s own)']],
  checkbox: [['Space', 'check'], ['← → ↑ ↓', 'move and choose in a radio group']],
  select: [['↓ ↑', 'open, move'], ['Home, End', 'the first, the last (select)'], ['Enter', 'pick'], ['Esc', 'close'], ['typing', 'jumps (select), filters (combobox)'], ['Backspace', 'remove the last chip (multiple)']],
  listbox: [['(none)', 'it holds no focus: the control that opens it keeps its keys']],
  menu: [['↑ ↓', 'move'], ['Home, End', 'jump'], ['Enter, Space', 'pick'], ['→ ←', 'open, close a submenu'], ['Esc', 'close, focus back'], ['Shift+F10', 'open the context menu']],
  dialog: [['Tab', 'stays inside'], ['Esc', 'close, focus back']],
  popover: [['Esc', 'close'], ['Tab', 'past the last control closes it']],
  tooltip: [['focus', 'shows it'], ['Esc', 'hides it']],
  toast: [['Tab', 'to the toast’s action']],
  command: [['⌘K, Ctrl+K', 'open, close'], ['↓ ↑', 'move'], ['Enter', 'run'], ['Esc', 'close, focus back']],
  tabs: [['← →', 'choose'], ['Home, End', 'jump'], ['Tab', 'one stop, then the panel']],
  table: [['Space', 'select a row (selectable)'], ['Enter', 'sort by a sortable header']],
  grid: [['← → ↑ ↓', 'cell to cell'], ['Home, End', 'the row’s ends'], ['Ctrl+Home, Ctrl+End', 'the grid’s ends'], ['PageUp, PageDown', 'a screenful'], ['Enter', 'sort (header), activate (row)'], ['Space', 'select the row'], ['Shift+← →', 'resize the column (header)']],
  list: [['Space, Enter', 'pick up, drop (the grip)'], ['↑ ↓', 'move the row held'], ['Esc', 'put it back']],
  disclosure: [['↑ ↓, Home, End', 'between headers (accordion), rows (tree)'], ['→ ←', 'open, close (tree)'], ['Enter, Space', 'toggle, select'], ['typing', 'jumps (tree)']],
  date: [['← →', 'a day'], ['↑ ↓', 'a week'], ['PageUp, PageDown', 'a month'], ['Shift+PageUp, PageDown', 'a year'], ['Home, End', 'the week’s ends'], ['Enter, Space', 'choose']],
  week: [['Tab', 'to an event, to a day’s “New event”'], ['Enter', 'open, create']],
  otp: [['digit', 'fills, moves on'], ['Backspace', 'back from an empty cell'], ['← →', 'move']],
  chips: [['Enter, comma', 'add'], ['Backspace', 'in the empty input, remove the last']],
  form: [['Enter', 'in a field, submit: every error shown, the first invalid field focused']],
  color: [['Tab', 'to each preset, a button (aria-pressed)'], ['Enter', 'take a typed hex value']],
  slider: [['← ↓, → ↑', 'a step'], ['PageUp, PageDown', 'ten steps'], ['Home, End', 'the ends']],
  upload: [['Enter, Space', 'on “choose files”: the system’s file dialog']],
  card: [['Tab', 'one stop for a linked card']],
}
