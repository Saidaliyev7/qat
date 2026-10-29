// `qat migrate` for Angular (Phase 10 B2): the template parser, expressions and pipes, the RxJS
// streams by what they are, the fixture app converted (each mapping, the honest unconverted list,
// every output compiling), --keep-unconverted, the DI map, the audit, package.json, and the
// converted fixture built with `qat compress`.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTemplate } from '../src/migrate-angular/template.js'
import { convertExpr } from '../src/migrate-angular/expr.js'
import { migrateAngularProject, renameReserved, rewriteForms, rewriteRx, unshadow } from '../src/migrate-angular/index.js'
import { mapAngular, mapAngularMarkdown } from '../src/migrate-angular/map.js'
import { auditAngular, isAngular, writeAngularPackage } from '../src/migrate-angular/cli.js'

const repo = process.cwd()
const fixture = join(repo, 'packages/toolchain/test/fixtures/angular-app')
const qat = join(repo, 'packages/toolchain/bin/qat.js')

describe('the template parser', () => {
  it('control flow blocks, structural directives and every binding kind', () => {
    const { nodes, errors } = parseTemplate(`@if (a; as b) { <p [title]="b" (click)="go($event)" [(ngModel)]="v" #box *ngIf="x; else y">{{ b | uppercase }}</p> } @else if (c) { c } @else { d }
@for (o of list; track o.id; let i = $index) { <li>{{ i }}</li> } @empty { none }
@switch (k) { @case (1) { one } @default { other } }
@let total = a + 1;`)
    expect(errors).toEqual([])
    expect(nodes.filter((n: any) => n.type !== 'text').map((n: any) => n.type)).toEqual(['if', 'for', 'switch', 'let'])
    const p = (nodes[0] as any).branches[0].children.find((n: any) => n.type === 'el')
    expect(p.attrs.map((a: any) => `${a.kind}:${a.key}`)).toEqual(['prop:title', 'event:click', 'two-way:ngModel', 'ref:box', 'structural:ngIf'])
    expect((nodes[0] as any).branches.map((b: any) => b.cond)).toEqual(['a', 'c', null])
    expect((nodes.filter((n: any) => n.type === 'for')[0] as any).track).toBe('o.id')
  })
})

describe('expressions and pipes', () => {
  const ctx = () => ({ pipes: new Map([['money', 'moneyPipe']]), used: new Set<string>(), todo: () => {}, construct: () => {}, signals: new Set(['count']) })
  it('Angular’s pipes as functions (Intl helpers for date/currency/number), translate as t, the app’s pipes, signal reads', () => {
    const c = ctx()
    expect(convertExpr(`o.placed | date: 'shortDate'`, c)).toBe(`formatDate(o.placed, 'shortDate')`)
    expect(convertExpr(`'orders.title' | translate`, c)).toBe(`t('orders.title')`)
    expect(convertExpr(`o.total | money`, c)).toBe(`moneyPipe(o.total)`)
    expect(convertExpr(`count() + 1 || $any(x)!`, c)).toBe(`count + 1 || (x)`)
    expect([...c.used].sort()).toEqual(['formatDate', 'pipe:money', 't'])
  })
})

describe('RxJS by what the stream is', () => {
  const env = { self: null, services: new Map([['SessionService', { states: new Map([['user', 'subject']]), requests: new Set(['restore']), injected: new Map(), requestFields: new Set() }]]), singletons: new Map([['sessionService', 'SessionService']]) }
  const run = (code: string, mode: 'setup' | 'handler') => {
    const kinds: string[] = []
    const out = rewriteRx(code, { construct: (k: string, a: boolean) => kinds.push(`${a ? '+' : '-'}${k}`), todo: () => {}, env: env as any, mode })
    return { out, kinds }
  }
  it('a request: a promise; its operators steps', () => {
    expect(run(`http.get('/x').pipe(map((r) => r.a), catchError(() => of(null))).subscribe((a) => (v = a))`, 'handler').out).toBe(`http.get('/x').then((r) => r.a).catch(() => Promise.resolve(null)).then((a) => (v = a))`)
  })
  it('state: an effect in setup (it re-runs, as the subscription did), its current value in a handler', () => {
    expect(run(`sessionService.user.subscribe((u) => (name = u))`, 'setup').out).toBe(`effect(() => {\n  const v = sessionService.user()\n  untrack(() => Promise.resolve(v).then((u) => (name = u)))\n})`)
    expect(run(`sessionService.user.pipe(take(1)).subscribe((u) => (name = u))`, 'setup').out).toBe(`Promise.resolve(sessionService.user()).then((u) => (name = u))`)
  })
  it('a stream over time is left as written and named', () => {
    const r = run(`timer(1000).pipe(debounceTime(5)).subscribe(() => tick())`, 'setup')
    expect(r.out).toBe(`timer(1000).pipe(debounceTime(5)).subscribe(() => tick())`)
    expect(r.kinds).toEqual(['-rxjs stream over time (debounceTime)'])
  })
})

describe('code rewriting', () => {
  it('a reactive form’s API on @qat/form (an error by validator through the field’s validity)', () => {
    const kinds: string[] = []
    const used = new Set<string>()
    expect(rewriteForms(`if (f.invalid) return; save(f.value); f.patchValue({ a: 1 }); x = f.get('email')?.errors?.required`, ['f'], (k: string) => kinds.push(k), () => {}, used)).toBe(`if (!f.valid) return; save(f.values); Object.assign(f.values, { a: 1 }); x = invalidBy(f, 'email', 'required')`)
    expect(used.has('invalidBy')).toBe(true)
  })
  it('a local named as a member is renamed before `this.` goes; a name Qat reserves is renamed where declared', () => {
    expect(unshadow(`function set(errorList: E) { this.errorList = errorList ? [1] : [] }`, new Set(['errorList']))).toBe(`function set(errorList_: E) { this.errorList = errorList_ ? [1] : [] }`)
    expect(unshadow(`.then(([article, n]) => this.article.set(article))`, new Set(['article']))).toBe(`.then(([article_, n]) => this.article.set(article_))`)
    expect(renameReserved(`let visible = state(true); f({ visible: visible })`, 'visible')).toBe(`let visible_ = state(true); f({ visible: visible_ })`)
  })
})

describe('the fixture app, converted', () => {
  const r: any = migrateAngularProject(fixture)
  const out = (f: string) => r.files.find((x: any) => x.out === f)?.code ?? ''
  it('coverage, and every unconverted construct named (the RxJS pattern or the Angular feature)', () => {
    expect(isAngular(fixture)).toBe(true)
    expect(r.coverage).toBeGreaterThan(0.98)
    expect(r.unresolved).toEqual([
      ['rxjs stream over time', 1],
      ['directive (attribute or structural)', 1],
    ])
    expect(r.files.flatMap((f: any) => f.errors)).toEqual([]) // (every output compiles)
    expect(r.files.flatMap((f: any) => f.todos).sort()).toEqual(['`timer(30000)`: a stream over time — a signal, an effect, or a timer with its cleanup', 'an Angular directive: a Qat component, an action (`ref`) or an attribute binding does what it did'])
    expect(out('src/app/orders/orders.qx')).toContain('// TODO:qat `timer(30000)`')
  })
  it('a component: signals, computed, inputs, outputs, lifecycle; its template’s blocks, bindings, pipes and Material', () => {
    const orders = out('src/app/orders/orders.qx')
    for (const s of [
      `let status = state('open')`,
      `let count = derived(status.length)`,
      `let rows$Request = state(() => ordersService.list('open'))`,
      `let rows$ = load(() => rows$Request())`,
      'rows$Request = () => ordersService.list(status)',
      `{for (const [$i, o] of entries((rows$.data)))}`,
      'class:last={$i === ((rows$.data)).length - 1}',
      `{formatCurrency(o.total, 'AZN')} · {moneyPipe(o.total)} · {formatDate(o.placed, 'shortDate')}`,
      `<Menu label={\`Status\`} items={[{ label: \`Open\`, onSelect: () => { pick('open') } }`,
      '<Checkbox label={`Show archived`} bind:checked={showArchived} />',
      '<table class="mat-table">',
      `{switch (status)}`,
      `{t('orders.title')}`,
      '<OrderRowComponent order={o} on:cancelled={() => refresh()} />',
      '<style>\n:scope { display: block; }',
    ])
      expect(orders).toContain(s)
    const row = out('src/app/orders/order-row.qx')
    expect(row).toContain('export function OrderRow({ order })')
    expect(row).toContain('onChanges(() => ({ order }), ngOnChanges)')
    expect(row).toContain(`ordersService.cancel(order.id).then(() => emit('cancelled', order.id))`)
  })
  it('services: state as signals and computed, requests as promises, the app’s one instance; tokens; pipes', () => {
    const session = out('src/app/shared/session.service.ts')
    expect(session).toContain('private userSubject = signal<User | null>(null);')
    expect(session).toContain('user = computed(() => this.userSubject());')
    expect(session).toContain('signedIn = computed(() => ((u) => !!u)(this.user()));')
    expect(session).toContain(`return http.get<User>('/session').then((v) => (((u) => this.userSubject.set(u))(v), v));`)
    expect(session).toContain('export const sessionService = new SessionService()')
    expect(out('src/app/shared/orders.service.ts')).toContain(`const params = new HttpParams().set('status', status);`)
    expect(out('src/app/shared/page-size.ts')).toContain('export const PAGE_SIZE = (() => 20)();')
    expect(out('src/app/shared/money.pipe.ts')).toContain('export const moneyPipe = (value, ...args) => theMoneyPipe.transform(value, ...args)')
  })
  it('forms: a FormGroup as form(), its validators as the schema, an error by validator, a lone control as state', () => {
    const s = out('src/app/orders/settings.qx')
    for (const x of [
      `import { form as createForm } from '@qat/form'`,
      `let form = createForm({ email: { required: true, type: 'email' }, name: { value: sessionService.current()?.name ?? '', minLength: 2 } })`,
      'if (!form.valid) return;',
      'saved = `${form.values.email} ${note}`;',
      `(note = '')`,
      `<input type="email" name="email" ref={form.field("email")} />`,
      `{if (invalidBy(form, 'email', 'required'))}`,
      '<textarea bind:value={note}></textarea>',
      '<button type="submit" disabled={!form.valid}>',
    ])
      expect(s).toContain(x)
  })
  it('the router: guards, resolvers, lazy pages, redirects, the bootstrapped component as the root layout; app.config and main', () => {
    const routes = out('src/app/routes.js')
    expect(routes).toContain(`"/": layout(() => import("./app.qx").then((m) => m.AppComponent), {`)
    expect(routes).toContain(`"/orders/:id": page(() => import("./orders/order.qx").then((m) => m.OrderComponent), { load: ngResolve({ order: orderResolver }) }),`)
    expect(routes).toContain(`"/settings": guard(ngGuard([() => ((on) => on)(sessionService.signedIn())]), page(() => import("./orders/settings.qx").then((m) => m.SettingsComponent))),`)
    expect(routes).toContain(`"/old": page("../qat-migrate/outlet.qx", { load: () => { throw redirect("/") } }),`)
    const config = out('src/app/app.config.ts')
    expect(config).toContain('http.use(apiInterceptor)')
    expect(config).toContain('() => sessionService.restore()')
    expect(out('src/main.js')).toContain(`import { initializers } from "./app/app.config.ts"\nimport routes from "./app/routes.js"\n\nfor (const init of initializers) init()\n\nrender(routes, document.getElementById('app'))`)
    expect(out('index.html')).toContain('<div id="app"></div>')
    expect(out('index.html')).toContain('<script type="module" src="/src/main.js"></script>')
    expect(out('src/app/orders/order.qx')).toContain(`const v = data`)
  })
})

describe('--keep-unconverted, the map, the audit, package.json', () => {
  it('a component not converted in full stays Angular (bridged), with the app’s components its template uses', () => {
    const r: any = migrateAngularProject(fixture, { keepUnconverted: true })
    expect(r.bridged.map((b: any) => b.angular).sort()).toEqual(['OrderRowComponent', 'OrdersComponent'])
    expect(r.coverage).toBe(1 - r.unresolved.reduce((n: number, [, k]: any) => n + k, 0) / r.constructs)
    expect(r.files.find((f: any) => f.out === 'src/app/routes.js').code).toContain(`import("./orders/orders.component.ts").then((m) => m.OrdersComponent)`)
  })
  it('the DI graph: a store, an API module, the token, the interceptor', () => {
    const m = mapAngular(fixture)
    expect(m.proposals.map((p) => `${p.safe ? 'safe ' : ''}${p.id}`).sort()).toEqual(['interceptor:src/app/shared/api.interceptor.ts', 'safe api:OrdersService', 'safe store:SessionService', 'safe token:PAGE_SIZE'])
    expect(mapAngularMarkdown(m)).toContain('SessionService -. inject .-> src_app_app_component_ts_AppComponent')
  })
  it('the audit: Angular’s own replaced, an Angular-only package bridged, the rest as it is; package.json written', () => {
    const rows = Object.fromEntries(auditAngular(fixture).map((r) => [r.name, r.verdict]))
    expect(rows).toMatchObject({ '@angular/core': 'replaced by', rxjs: 'replaced by', 'ngx-charts-thing': 'keep via bridge-angular', dayjs: 'works as is', typescript: 'works as is' })
    const { changes, pkg } = writeAngularPackage(fixture, { write: false })
    expect(changes.removed).toContain('@angular/core')
    expect(changes.added).toEqual(expect.arrayContaining(['@qat/router', '@qat/form', 'qat', '@qat/toolchain']))
    expect(pkg.scripts).toEqual({ start: 'qat dev', build: 'qat compress' })
  })
})

describe('the converted fixture builds (qat migrate, qat add, qat compress)', () => {
  it('migrate --write-package writes it; the qat/ui components it names added; compress builds it', () => {
    const copy = join(repo, 'packages/toolchain/test/.out/angular-fixture')
    rmSync(copy, { recursive: true, force: true })
    mkdirSync(copy, { recursive: true })
    cpSync(fixture, copy, { recursive: true })
    const m = spawnSync(process.execPath, [qat, 'migrate', copy, '--write-package'], { encoding: 'utf8' })
    expect(m.status).toBe(0)
    expect(m.stdout).toContain('Angular constructs converted automatically')
    expect(existsSync(join(copy, 'src/app/orders/orders.component.ts'))).toBe(false) // (the Angular files replaced go)
    mkdirSync(join(copy, 'node_modules/@qat'), { recursive: true })
    for (const [name, dir] of [['qat', 'qat'], ['@qat/router', 'router'], ['@qat/form', 'form'], ['@qat/load', 'load'], ['@qat/toolchain', 'toolchain'], ['@qat/ui', 'ui']]) symlinkSync(join(repo, 'packages', dir), join(copy, 'node_modules', name), 'dir')
    const add = spawnSync(process.execPath, [qat, 'add', 'menu', 'checkbox'], { encoding: 'utf8', cwd: copy })
    expect(add.status, add.stderr).toBe(0)
    const c = spawnSync(process.execPath, [qat, 'compress'], { encoding: 'utf8', cwd: copy })
    expect(c.status, c.stderr.slice(0, 2000)).toBe(0)
    expect(readFileSync(join(copy, 'dist/index.html'), 'utf8')).toContain('<div id="app"></div>')
  }, 120_000)
})
