// Angular Material's common components in a migrated template (Phase 10 B2). Most are a styled
// element: they become that element with a class the app's CSS can take over (a card is an
// <article class="mat-card">, a form field a <div class="mat-form-field">). A few become qat/ui's
// components (`qatjs add checkbox select tabs`): the checkbox, the slide toggle. The rest (menus,
// date pickers, tables, side navs, chips, sliders…) stay unconverted, each named: a qat/ui component
// written by hand, or the Angular component kept with @qatjs/bridge-angular.
import { convertExpr } from './expr.js'
import { ngForParams } from './template.js'

/** a Material element → an HTML element with a class (its children kept) */
const html = (/** @type {string} */ tag, /** @type {string} */ cls, /** @type {string[]} */ extra = []) => () => ({ tag, attrs: [`class=${JSON.stringify(cls)}`, ...extra] })

/** a text-only child list's text (a checkbox's label), or null */
const textOf = (/** @type {any} */ n) => {
  if (n.children.some((/** @type {any} */ k) => k.type !== 'text' && k.type !== 'comment')) return null
  const parts = n.children.flatMap((/** @type {any} */ k) => (k.type === 'text' ? k.parts : []))
  return parts
}

/** the qat/ui components a converted Material component is: import name and file under src/ui */
export const MATERIAL = {
  checkbox: { ui: { name: 'Checkbox', file: 'checkbox/checkbox.qx' } },
  radio: { ui: { name: 'RadioGroup', file: 'checkbox/checkbox.qx' } },
  toggle: { ui: { name: 'Toggle', file: 'toggle/toggle.qx', default: true } },
  menu: { ui: { name: 'Menu', file: 'menu/menu.qx' } },
  segmented: { ui: { name: 'Segmented', file: 'segmented/segmented.qx', default: true } },
  tabs: { ui: { name: 'Tabs', file: 'tabs/tabs.qx', default: true } },
}

/** a static attribute's value, or a bound one's expression, by name */
const attrOf = (/** @type {any} */ n, /** @type {string} */ key, /** @type {(e: string) => string} */ x) => {
  const a = n.attrs.find((/** @type {any} */ a) => a.key === key && (a.kind === 'static' || a.kind === 'prop'))
  return !a ? null : a.kind === 'static' ? JSON.stringify(a.value ?? '') : x(a.value)
}

/** an element's text (its icons left out), as a template literal: a menu item's or an option's label */
export function labelOf(/** @type {any} */ n, /** @type {(e: string) => string} */ x) {
  /** @type {string[]} */ const out = []
  let ok = true
  const visit = (/** @type {any} */ k) => {
    if (k.type === 'text') for (const p of k.parts) out.push(typeof p === 'string' ? p.replace(/\s+/g, ' ').replace(/[`\\$]/g, (c) => '\\' + c) : `\${${x(p.expr)}}`)
    else if (k.type === 'el' && (k.name === 'mat-icon' || k.attrs.some((/** @type {any} */ a) => /^matListItemIcon|^matPrefix|^matSuffix/.test(a.key)))) return
    else if (k.type === 'el') k.children.forEach(visit)
    else if (k.type !== 'comment') ok = false
  }
  n.children.forEach(visit)
  const t = out.join('').trim()
  return ok ? '`' + t + '`' : null
}

/**
 * The children of a Material group as qat/ui's data: one object per child element that `is` (a
 * static child, or one in a @for / *ngFor: a `.map`), each from `one(child, x)`. Any other child: null.
 * @param {any} n @param {(k: any) => boolean} is @param {(k: any, x: (e: string) => string) => string | null} one @param {any} c @param {(e: string, locals?: any) => string} xl
 */
export function itemsOf(n, is, one, c, xl) {
  /** @type {string[]} */ const parts = []
  for (const k of n.children) {
    if (k.type === 'comment' || (k.type === 'text' && k.parts.every((/** @type {any} */ p) => typeof p === 'string' && !p.trim()))) continue
    const st = k.type === 'el' && k.attrs.find((/** @type {any} */ a) => a.kind === 'structural' && a.key === 'ngFor')
    if (k.type === 'el' && is(k) && !st && !k.attrs.some((/** @type {any} */ a) => a.kind === 'structural')) {
      const o = one(k, (e) => xl(e))
      if (o === null) return null
      parts.push(o)
    } else if ((k.type === 'for' && k.children.filter((/** @type {any} */ y) => y.type === 'el').length === 1 && k.children.every((/** @type {any} */ y) => y.type !== 'el' ? y.type === 'comment' || (y.type === 'text' && y.parts.every((/** @type {any} */ p) => typeof p === 'string' && !p.trim())) : is(y))) || (st && is(k))) {
      const p = st ? ngForParams(String(st.value)) : k
      const el = st ? { ...k, attrs: k.attrs.filter((/** @type {any} */ a) => a !== st) } : k.children.find((/** @type {any} */ y) => y.type === 'el')
      const locals = { $index: '$i', ...Object.fromEntries(Object.entries(p.locals ?? {}).map(([a, b]) => [a, b === '$index' ? '$i' : b])) }
      const o = one(el, (e) => xl(e, locals))
      if (o === null) return null
      parts.push(`...(${xl(p.of)} ?? []).map((${p.item}, $i) => (${o}))`)
    } else return null
  }
  return `[${parts.join(', ')}]`
}

/** a checkbox-like Material control (mat-checkbox, mat-slide-toggle) → qat/ui's, its text the label */
const control = (/** @type {'checkbox' | 'toggle'} */ ui, /** @type {string} */ tag) => (/** @type {any} */ n, /** @type {any} */ c) => {
  const parts = textOf(n)
  if (!parts) return null
  const x = (/** @type {string} */ e) => convertExpr(e, { ...c, locals: Object.assign({}, ...c.localsStack) })
  const label = parts.map((/** @type {any} */ p) => (typeof p === 'string' ? p.replace(/\s+/g, ' ') : `\${${x(p.expr)}}`)).join('').trim()
  /** @type {string[]} */ const attrs = [`label={\`${label.replace(/`/g, '\\`')}\`}`]
  for (const a of n.attrs) {
    if (a.kind === 'two-way' && (a.key === 'ngModel' || a.key === 'checked')) attrs.push(`bind:checked={${x(a.value)}}`)
    else if (a.kind === 'prop' && /^(checked|disabled|indeterminate)$/.test(a.key)) attrs.push(`${a.key}={${x(a.value)}}`)
    else if (a.kind === 'event' && (a.key === 'change' || a.key === 'checkedChange' || a.key === 'ngModelChange')) attrs.push(`on:update:checked={($event) => ${x(a.value).replace(/\$event\.checked/g, '$event')}}`)
    else if (a.kind === 'static' && /^(disabled|name|value)$/.test(a.key)) attrs.push(a.value === null ? a.key : `${a.key}=${JSON.stringify(a.value)}`)
    else if (a.kind === 'static' && a.key === 'formControlName') attrs.push(`bind:checked={${c.formName ?? c.forms[0] ?? 'form'}.values.${a.value}}`)
    else if (a.kind !== 'static' || !/^(color|labelPosition|class)$/.test(a.key)) return null
  }
  return { tag, attrs, ui, children: false }
}

/** a group's bound value: [(ngModel)], formControlName (the form's value), [value] + (change) */
function boundValue(/** @type {any} */ n, /** @type {any} */ c, /** @type {(e: string) => string} */ x) {
  for (const a of n.attrs) {
    if (a.kind === 'two-way' && (a.key === 'ngModel' || a.key === 'value')) return `bind:value={${x(a.value)}}`
    if (a.kind === 'static' && a.key === 'formControlName') return `bind:value={${c.formName ?? c.forms[0] ?? 'form'}.values.${a.value}}`
  }
  const v = n.attrs.find((/** @type {any} */ a) => a.kind === 'prop' && a.key === 'value')
  return v ? `value={${x(v.value)}}` : ''
}

/** a mat-radio-group → qat/ui's RadioGroup, its buttons the options */
const radioGroup = (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x, /** @type {any} */ xl) => {
  const items = itemsOf(n, (k) => k.name === 'mat-radio-button', (k, y) => {
    const v = attrOf(k, 'value', y)
    const l = labelOf(k, y)
    if (v === null || l === null) return null
    const d = attrOf(k, 'disabled', y)
    return `{ value: ${v}, label: ${l}${d ? `, disabled: ${d === '""' ? 'true' : d}` : ''} }`
  }, c, xl)
  if (items === null) return null
  const label = attrOf(n, 'aria-label', x) ?? attrOf(n, 'aria-labelledby', x) ?? '""'
  return { jsx: `<RadioGroup label={${label}} options={${items}} ${boundValue(n, c, x)} />`, ui: 'radio' }
}

/** a mat-button-toggle-group (single choice) → qat/ui's Segmented */
const toggleGroup = (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x, /** @type {any} */ xl) => {
  if (n.attrs.some((/** @type {any} */ a) => a.key === 'multiple')) return null
  const items = itemsOf(n, (k) => k.name === 'mat-button-toggle', (k, y) => {
    const v = attrOf(k, 'value', y)
    const l = labelOf(k, y)
    return v === null || l === null ? null : `{ value: ${v}, label: ${l} }`
  }, c, xl)
  if (items === null) return null
  const label = attrOf(n, 'aria-label', x) ?? attrOf(n, 'name', x) ?? '""'
  return { jsx: `<Segmented label={${label}} options={${items}} ${boundValue(n, c, x)} />`, ui: 'segmented' }
}

/** a mat-tab-group → qat/ui's Tabs: each tab an item, its content by id */
const tabGroup = (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x) => {
  const tabs = n.children.filter((/** @type {any} */ k) => k.type === 'el')
  if (!tabs.length || tabs.some((/** @type {any} */ k) => k.name !== 'mat-tab' || k.attrs.some((/** @type {any} */ a) => a.kind === 'structural'))) return null
  const items = []
  const bodies = []
  for (const [i, t] of tabs.entries()) {
    const label = attrOf(t, 'label', x)
    if (label === null) return null
    items.push(`{ id: 'tab${i}', label: ${label} }`)
    bodies.push([`tab${i}`, t.children])
  }
  return { tabs: { items: `[${items.join(', ')}]`, bodies }, ui: 'tabs' }
}

/** a menu item: a button (or link) with mat-menu-item */
const isItem = (/** @type {any} */ k) => k.type === 'el' && k.attrs.some((/** @type {any} */ a) => a.key === 'mat-menu-item')

/** a mat-menu's items as qat/ui Menu entries, or null */
export function menuItems(/** @type {any} */ menu, /** @type {any} */ c, /** @type {any} */ xl) {
  return itemsOf(menu, isItem, (k, y) => {
    if (k.attrs.some((/** @type {any} */ a) => a.key === 'matMenuTriggerFor')) return null
    const label = labelOf(k, y)
    if (label === null) return null
    const click = k.attrs.find((/** @type {any} */ a) => a.kind === 'event' && a.key === 'click')
    const link = k.attrs.find((/** @type {any} */ a) => a.key === 'routerLink')
    const disabled = k.attrs.find((/** @type {any} */ a) => a.key === 'disabled')
    let select = click ? `() => { ${y(String(click.value).trim().replace(/;\s*$/, ''))} }` : null
    if (!select && link) {
      c.used?.add('navigate')
      select = `() => navigate(${link.kind === 'static' ? JSON.stringify('/' + String(link.value).replace(/^\//, '')) : y(link.value)})`
    }
    return `{ label: ${label}${select ? `, onSelect: ${select}` : ''}${disabled ? `, disabled: ${disabled.kind === 'prop' ? y(disabled.value) : 'true'}` : ''} }`
  }, c, xl)
}

/** a menu trigger → <Menu label={its content} items={the menu's items} /> */
function menuOf(/** @type {any} */ trigger, /** @type {string} */ name, /** @type {any} */ c, /** @type {any} */ x, /** @type {any} */ xl) {
  const menu = c.menus?.get(name)
  if (!menu) return null
  const items = menuItems(menu, c, xl)
  if (items === null) return null
  const text = labelOf(trigger, x)
  const iconOnly = trigger.children.every((/** @type {any} */ k) => k.type === 'comment' || (k.type === 'text' && k.parts.every((/** @type {any} */ p) => typeof p === 'string' && !p.trim())) || (k.type === 'el' && k.name === 'mat-icon'))
  const aria = attrOf(trigger, 'aria-label', x) ?? attrOf(trigger, 'matTooltip', x)
  const label = iconOnly ? `{<span class="material-icons" aria-hidden="true">${labelOf(trigger.children.find((/** @type {any} */ k) => k.type === 'el') ?? { children: [] }, x)?.slice(1, -1) ?? ''}</span>}` : `{${text}}`
  return { jsx: `<Menu label=${label} items={${items}}${iconOnly ? ` plain${aria ? ` ariaLabel={${aria}}` : ''}` : ''} />`, ui: 'menu' }
}

/** a template's mat-menus by their ref (#name="matMenu"), and those every item of which converts */
export function menusOf(/** @type {any[]} */ nodes) {
  /** @type {Map<string, any> & { convertible?: Set<string> }} */ const menus = new Map()
  const visit = (/** @type {any} */ n) => {
    if (n.type === 'el' && n.name === 'mat-menu') {
      const ref = n.attrs.find((/** @type {any} */ a) => a.kind === 'ref')?.key
      if (ref) menus.set(ref, n)
    }
    for (const k of n.children ?? []) visit(k)
    for (const b of n.branches ?? []) b.children.forEach(visit)
    for (const b of n.cases ?? []) b.children.forEach(visit)
    for (const k of n.empty ?? []) visit(k)
  }
  nodes.forEach(visit)
  menus.convertible = new Set([...menus].filter(([, m]) => menuItems(m, {}, (/** @type {string} */ e) => e) !== null).map(([k]) => k))
  return menus
}

/**
 * A Material table (`<table mat-table>` or `<mat-table>`): its column definitions and row
 * definitions → a plain <table>, a row per item, each column's cell chosen with {switch}.
 * Returns the lines, or null when it is not the plain shape (columns, cells, a header and a row).
 */
export function tableOf(/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x, /** @type {string} */ indent) {
  const els = (/** @type {any} */ k) => k.children.filter((/** @type {any} */ y) => y.type === 'el')
  const structural = (/** @type {any} */ k, /** @type {string} */ key) => k.attrs.find((/** @type {any} */ a) => a.kind === 'structural' && a.key === key)
  const source = n.attrs.find((/** @type {any} */ a) => a.kind === 'prop' && a.key === 'dataSource')
  if (!source) return null
  /** @type {{ name: string, header: any | null, cell: any, item: string }[]} */ const cols = []
  let columns = null
  let headerColumns = null
  for (const k of els(n)) {
    const def = k.attrs.find((/** @type {any} */ a) => a.key === 'matColumnDef' || a.key === 'cdkColumnDef')
    if (def) {
      const kids = els(k)
      const header = kids.find((/** @type {any} */ y) => structural(y, 'matHeaderCellDef') || structural(y, 'cdkHeaderCellDef'))
      const cell = kids.find((/** @type {any} */ y) => structural(y, 'matCellDef') || structural(y, 'cdkCellDef'))
      if (!cell || kids.some((/** @type {any} */ y) => y !== header && y !== cell && !structural(y, 'matFooterCellDef'))) return null
      const sd = structural(cell, 'matCellDef') ?? structural(cell, 'cdkCellDef')
      const item = /let\s+([\w$]+)/.exec(String(sd.value))?.[1] ?? 'row'
      cols.push({ name: def.kind === 'static' ? JSON.stringify(def.value) : x(def.value), header, cell, item })
      continue
    }
    const hr = structural(k, 'matHeaderRowDef') ?? structural(k, 'cdkHeaderRowDef')
    if (hr) {
      headerColumns = x(String(hr.value).split(';')[0])
      continue
    }
    const rr = structural(k, 'matRowDef') ?? structural(k, 'cdkRowDef')
    if (rr) {
      const m = /columns\s*:\s*([^;]+)/.exec(String(rr.value))
      if (!m) return null
      columns = x(m[1].trim())
      continue
    }
    if (structural(k, 'matFooterRowDef') || structural(k, 'matNoDataRow')) continue
    return null
  }
  if (!columns || !cols.length) return null
  const strip = (/** @type {any} */ cell, /** @type {string} */ tag) => ({ ...cell, name: tag, attrs: cell.attrs.filter((/** @type {any} */ a) => a.kind !== 'structural' && !/^(mat|cdk)-?[a-z-]*(cell|Cell)$|^mat-sort-header$|^matColumnDef$/.test(a.key)) })
  const data = x(source.value)
  const cls = n.attrs.find((/** @type {any} */ a) => a.kind === 'static' && a.key === 'class')?.value
  const L = [`${indent}<table class=${JSON.stringify(['mat-table', cls].filter(Boolean).join(' '))}>`]
  if (headerColumns) {
    L.push(`${indent}  <thead>`, `${indent}    <tr>`, `${indent}      {for (const col of ${headerColumns})}`, `${indent}        {switch (col)}`)
    for (const col of cols) L.push(`${indent}          {case ${col.name}}`, col.header ? c.emitElement(strip(col.header, 'th'), [], c, `${indent}            `) : `${indent}            <th></th>`)
    L.push(`${indent}        {/switch}`, `${indent}      {/for}`, `${indent}    </tr>`, `${indent}  </thead>`)
  }
  L.push(`${indent}  <tbody>`, `${indent}    {for (const row of (${data})?.filteredData ?? (${data})?.data ?? ${data} ?? [])}`, `${indent}      <tr>`, `${indent}        {for (const col of ${columns})}`, `${indent}          {switch (col)}`)
  for (const col of cols) L.push(`${indent}            {case ${col.name}}`, c.emitElement(strip(col.cell, 'td'), [], { ...c, localsStack: [...c.localsStack, { [col.item]: 'row' }] }, `${indent}              `))
  L.push(`${indent}          {/switch}`, `${indent}        {/for}`, `${indent}      </tr>`, `${indent}    {/for}`, `${indent}  </tbody>`, `${indent}</table>`)
  return L.join('\n')
}

/** by element name */
const ELEMENTS = {
  'mat-table': (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x, /** @type {any} */ xl, /** @type {string} */ indent) => {
    const t = tableOf(n, c, x, indent)
    return t === null ? null : { lines: t }
  },
  'mat-radio-group': radioGroup,
  'mat-button-toggle-group': toggleGroup,
  'mat-tab-group': tabGroup,
  'mat-sidenav-container': html('div', 'mat-sidenav-container'),
  'mat-sidenav-content': html('main', 'mat-sidenav-content'),
  'mat-sidenav': (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x) => {
    const o = n.attrs.find((/** @type {any} */ a) => a.key === 'opened' && a.kind === 'prop')
    return { tag: 'aside', attrs: ['class="mat-sidenav"', ...(o ? [`hidden={!(${x(o.value)})}`] : [])], consumed: ['opened', 'mode', 'position', 'fixedInViewport', 'fixedTopGap', 'disableClose'] }
  },
  'mat-expansion-panel': (/** @type {any} */ n, /** @type {any} */ c, /** @type {any} */ x) => {
    const o = n.attrs.find((/** @type {any} */ a) => a.key === 'expanded')
    return { tag: 'details', attrs: ['class="mat-expansion-panel"', ...(o ? [o.kind === 'prop' ? `open={${x(o.value)}}` : 'open'] : [])], consumed: ['expanded', 'hideToggle'] }
  },
  'mat-accordion': html('div', 'mat-accordion'),
  'mat-expansion-panel-header': html('summary', 'mat-expansion-panel-header'),
  'mat-panel-title': html('span', 'mat-panel-title'),
  'mat-panel-description': html('span', 'mat-panel-description'),
  'mat-action-row': html('footer', 'mat-action-row'),
  'mat-chip-set': html('div', 'mat-chip-set', ['role="list"']),
  'mat-chip': html('span', 'mat-chip', ['role="listitem"']),
  'mat-datepicker': () => ({ jsx: '' }),
  'mat-datepicker-toggle': () => ({ jsx: '' }),
  'mat-slider': (/** @type {any} */ n) => {
    // <mat-slider min max step><input matSliderThumb [(ngModel)]="v" /></mat-slider> → one range input
    const thumbs = n.children.filter((/** @type {any} */ k) => k.type === 'el')
    if (thumbs.length !== 1 || thumbs[0].name !== 'input' || !thumbs[0].attrs.some((/** @type {any} */ a) => a.key === 'matSliderThumb')) return null
    const keep = n.attrs.filter((/** @type {any} */ a) => /^(min|max|step|disabled|aria-label)$/.test(a.key))
    return { replace: { ...thumbs[0], attrs: [{ name: 'type', key: 'type', kind: 'static', value: 'range' }, ...keep, ...thumbs[0].attrs.filter((/** @type {any} */ a) => a.key !== 'matSliderThumb')] } }
  },
  'mat-form-field': html('div', 'mat-form-field'),
  'mat-label': html('label', 'mat-label'),
  'mat-error': html('small', 'mat-error', ['role="alert"']),
  'mat-hint': html('small', 'mat-hint'),
  'mat-card': html('article', 'mat-card'),
  'mat-card-header': html('header', 'mat-card-header'),
  'mat-card-title': html('h3', 'mat-card-title'),
  'mat-card-subtitle': html('p', 'mat-card-subtitle'),
  'mat-card-content': html('div', 'mat-card-content'),
  'mat-card-actions': html('footer', 'mat-card-actions'),
  'mat-card-footer': html('footer', 'mat-card-footer'),
  'mat-icon': html('span', 'material-icons', ['aria-hidden="true"']),
  'mat-divider': html('hr', 'mat-divider'),
  'mat-toolbar': html('header', 'mat-toolbar'),
  'mat-toolbar-row': html('div', 'mat-toolbar-row'),
  'mat-list': html('ul', 'mat-list'),
  'mat-nav-list': html('nav', 'mat-nav-list'),
  'mat-list-item': html('li', 'mat-list-item'),
  'mat-grid-list': html('div', 'mat-grid-list'),
  'mat-grid-tile': html('div', 'mat-grid-tile'),
  'mat-select': html('select', 'mat-select'),
  'mat-option': html('option', 'mat-option'),
  'mat-progress-bar': html('progress', 'mat-progress-bar'),
  'mat-spinner': html('progress', 'mat-spinner'),
  'mat-progress-spinner': html('progress', 'mat-spinner'),
  'mat-checkbox': control('checkbox', 'Checkbox'),
  'mat-slide-toggle': control('toggle', 'Toggle'),
}

/** attribute directives on a native element that are only Material's look: dropped, a class kept */
const LOOKS = /^(matTooltipPosition|matTooltipShowDelay|matTooltipHideDelay|mat-list-item|matListItemMeta|mat-line|matButtonIcon|matIconButton|mat-flat-button|mat-menu-item|matSort|matChipAvatar|matChipTrailingIcon|matChipRemove|matButton|mat-button|mat-raised-button|mat-flat-button|mat-stroked-button|mat-icon-button|mat-fab|mat-mini-fab|matIconButton|matFab|matMiniFab|matInput|matSuffix|matPrefix|matIconSuffix|matIconPrefix|matTextSuffix|matTextPrefix|matLine|matListItemIcon|matListItemTitle|matListItemLine|matListItemAvatar|matCardAvatar|matCardImage|mat-card-image|mat-card-avatar|color|appearance|mode|diameter)$/

/**
 * A Material element (or a native element carrying Material's look), and how it converts.
 * @param {any} n the template element
 * @typedef {{ tag?: string, attrs?: string[], ui?: string, children?: boolean, jsx?: string, lines?: string, replace?: any, tabs?: { items: string, bodies: [string, any[]][] }, consumed?: string[] }} Converted
 * @returns {{ key: string, consumed: Set<string>, convert: (n: any, c: any, x?: any, xl?: any, indent?: string) => Converted | null } | null}
 */
export function materialElement(n, /** @type {any} */ c = {}) {
  // a menu trigger: the menu it opens, as qat/ui's Menu; the mat-menu itself, then, nothing
  const trig = n.attrs.find((/** @type {any} */ a) => a.kind === 'prop' && a.key === 'matMenuTriggerFor')
  if (trig) return { key: 'mat-menu', consumed: new Set([trig.name]), convert: (/** @type {any} */ el, /** @type {any} */ cc, /** @type {any} */ x, /** @type {any} */ xl) => menuOf(el, String(trig.value).trim(), cc, x, xl) }
  if (n.name === 'mat-menu') {
    const ref = n.attrs.find((/** @type {any} */ a) => a.kind === 'ref')?.key
    return { key: 'mat-menu', consumed: new Set(), convert: () => (ref && c.menus?.convertible?.has(ref) ? { jsx: '' } : null) }
  }
  // a Material table on a native <table>
  if (n.name === 'table' && n.attrs.some((/** @type {any} */ a) => a.key === 'mat-table' || a.key === 'cdk-table')) return { key: 'mat-table', consumed: new Set(), convert: /** @type {any} */ (ELEMENTS)['mat-table'] }
  // a date input: the browser's own picker
  if (n.name === 'input' && n.attrs.some((/** @type {any} */ a) => a.key === 'matDatepicker')) {
    const drop = n.attrs.filter((/** @type {any} */ a) => a.key === 'matDatepicker' || (a.kind === 'static' && LOOKS.test(a.key)))
    return { key: 'matDatepicker', consumed: new Set(drop.map((/** @type {any} */ a) => a.name)), convert: () => ({ tag: 'input', attrs: ['type="date"'] }) }
  }
  const el = /** @type {any} */ (ELEMENTS)[n.name]
  if (el) return { key: n.name, consumed: new Set(n.attrs.filter((/** @type {any} */ a) => a.kind === 'static' && LOOKS.test(a.key)).map((/** @type {any} */ a) => a.name)), convert: el }
  if (/^(mat|mtx|cdk)-/.test(n.name)) return { key: n.name, consumed: new Set(), convert: () => null }
  const looks = n.attrs.filter((/** @type {any} */ a) => a.kind === 'static' && LOOKS.test(a.key) && /^mat|^color$|^appearance$/.test(a.key))
  if (!looks.some((/** @type {any} */ a) => /^mat/.test(a.key))) return null
  const names = looks.map((/** @type {any} */ a) => a.key).filter((/** @type {string} */ k) => /^mat/.test(k))
  return {
    key: names[0],
    consumed: new Set(looks.map((/** @type {any} */ a) => a.name)),
    convert: (/** @type {any} */ el) => ({ tag: el.name, attrs: [`class=${JSON.stringify(names.map((/** @type {string} */ k) => k.replace(/^mat(?=[A-Z])/, 'mat-').replace(/[A-Z]/g, (/** @type {string} */ c) => '-' + c.toLowerCase())).join(' '))}`] }),
  }
}
