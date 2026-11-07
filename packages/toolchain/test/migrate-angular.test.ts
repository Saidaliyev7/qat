// `qatjs migrate` for Angular (Phase 10 B2): the template parser, expressions and pipes, the RxJS
// streams by what they are, the fixture app converted (each mapping, the honest unconverted list,
// every output compiling), --keep-unconverted, the DI map, the audit, package.json, and the
// converted fixture built with `qatjs compress`.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTemplate } from '../src/migrate-angular/template.js'
import { convertExpr } from '../src/migrate-angular/expr.js'
import { migrateAngularProject, renameReserved, rewriteForms, rewriteRx, unshadow } from '../src/migrate-angular/index.js'
import { mapAngular, mapAngularMarkdown } from '../src/migrate-angular/map.js'
import { auditAngular, isAngular, writeAngularPackage } from '../src/migrate-angular/cli.js'

const repo = process.cwd()
const fixture = join(repo, 'packages/toolchain/test/fixtures/angular-app')
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')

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
  it('a reactive form’s API on @qatjs/form (an error by validator through the field’s validity)', () => {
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
      `import { form as createForm } from '@qatjs/form'`,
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
    expect(changes.added).toEqual(expect.arrayContaining(['@qatjs/router', '@qatjs/form', '@qatjs/core', '@qatjs/toolchain']))
    expect(pkg.scripts).toEqual({ start: 'qatjs dev', build: 'qatjs compress' })
  })
  it('package.json for what the migrated app still needs: Sass for its SCSS, the packages its SCSS uses, Angular for a library it imports; the builders go (14 D, ng-matero)', () => {
    const { changes, pkg } = writeAngularPackage(fixture, { write: false, scss: true, styles: ['@angular/material'] })
    expect(pkg.devDependencies['sass-embedded']).toBe('^1.105.2')
    expect(pkg.dependencies['@angular/material']).toBe('^22.0.0')
    expect(changes.styles).toEqual(['@angular/material'])
    expect(pkg.qat.lint).toEqual({ 'class-unknown': 'warn' })
    const held = writeAngularPackage(fixture, { write: false, keep: ['@ngx-translate/core'] })
    expect(held.pkg.dependencies['@ngx-translate/core']).toBe('^17.0.0')
    expect(held.changes.held).toEqual(['@ngx-translate/core'])
    const bridged = writeAngularPackage(fixture, { write: false, keepAngular: true }).pkg
    expect(bridged.dependencies).toMatchObject({ '@angular/core': '^22.0.0', rxjs: '^7.8.0', '@qatjs/bridge-angular': expect.any(String) })
    expect(Object.fromEntries(auditAngular(fixture).map((r) => [r.name, r.verdict]))['@angular/cli']).toBe('replaced by')
  })
  it('the qat/ui table names each component as qat/ui exports it (a default export imported in braces was undefined, 14 D)', async () => {
    const { MATERIAL } = await import('../src/migrate-angular/material.js')
    for (const [k, v] of Object.entries(MATERIAL) as [string, any][]) {
      const src = readFileSync(join(repo, 'packages/ui/components', v.ui.file), 'utf8')
      expect(new RegExp(`^export ${v.ui.default ? 'default ' : ''}function ${v.ui.name}\\b`, 'm').test(src), k).toBe(true)
    }
  })
})

describe('what large apps had that the fixture did not (14 D: ng-matero, jhipster)', () => {
  it('a file of two components keeps both; a tsconfig alias and a barrel’s re-export name the converted files', () => {
    const dir = join(repo, 'packages/toolchain/test/.out/angular-14d')
    rmSync(dir, { recursive: true, force: true })
    const put = (f: string, t: string) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), t))
    put('package.json', JSON.stringify({ name: 'a', dependencies: { '@angular/core': '^22.0.0' } }))
    put('tsconfig.json', '{\n  // comments, as Angular writes them\n  "compilerOptions": { "paths": { "@shared": ["./src/app/shared"], "@shared/*": ["./src/app/shared/*"], "*": ["./src/*"] } }\n}\n')
    put('angular.json', JSON.stringify({ projects: { a: { projectType: 'application', architect: { build: { options: { plugins: ['build-plugins/i18n-esbuild.ts'] } } } } } }))
    put('src/environments/environment.ts', 'export const DEBUG = false\n')
    const comp = (name: string, sel: string, text: string) => `@Component({ selector: '${sel}', template: '<p>${text}</p>' })\nexport class ${name} {}\n`
    put('src/app/shared/badge/badge.component.ts', "import { Component } from '@angular/core'\n" + comp('Badge', 'app-badge', 'badge'))
    put('src/app/shared/index.ts', "export * from './badge/badge.component'\n")
    put('src/app/wrappers.ts', "import { Component } from '@angular/core'\n" + comp('WrapperCard', 'app-card', 'card') + comp('WrapperDiv', 'app-div', 'div'))
    put('src/app/page.component.ts', "import { Component } from '@angular/core'\nimport { Badge } from '@shared'\nimport { WrapperDiv } from './wrappers'\n@Component({ selector: 'app-page', imports: [Badge, WrapperDiv], template: '<app-badge /><app-div />' })\nexport class Page {}\n")
    put('src/app/util.ts', "import { Badge } from '@shared/badge/badge.component'\nimport { DEBUG } from 'environments/environment'\nimport { signal } from '@angular/core'\nexport const all = [Badge, DEBUG, signal]\n")
    put('src/app/service/item.service.ts', "import { Injectable, signal } from '@angular/core'\nimport { Subject } from 'rxjs'\n@Injectable({ providedIn: 'root' })\nexport class ItemService {\n  private readonly items = signal<string[]>([])\n  readonly list = this.items.asReadonly()\n  private readonly events = new Subject<string>()\n  find(id: string) { this.events.next(id); return Promise.resolve(id) }\n}\n")
    put('src/app/route/item-resolve.ts', "import { inject } from '@angular/core'\nimport { ActivatedRouteSnapshot } from '@angular/router'\nimport { ItemService } from '../service/item.service'\nconst itemResolve = (route: ActivatedRouteSnapshot) => {\n  const service = inject(ItemService)\n  return service.find(route.params['id'])\n}\nexport default itemResolve\n")
    put('src/app/app.routes.ts', "import { Routes } from '@angular/router'\nimport ItemResolve from './route/item-resolve'\nexport const routes: Routes = [{ path: 'x/:id', loadComponent: () => import('./page.component').then((m) => m.Page), resolve: { item: ItemResolve } }]\n")
    const report = migrateAngularProject(dir, { write: true }) as any
    // (the build's esbuild plugin: named, left by hand)
    expect(report.files.find((f: any) => f.file.endsWith('i18n-esbuild.ts'))?.todos[0]).toMatch(/an esbuild plugin of the Angular build — as a Rollup\/Vite plugin in package\.json#qat\.plugins/)
    expect(existsSync(join(dir, 'angular.json'))).toBe(true)
    const read = (f: string) => readFileSync(join(dir, f), 'utf8')
    expect(read('src/app/shared/index.ts')).toContain('export * from "./badge/badge.qx"')
    expect(read('src/app/wrappers.qx')).toMatch(/export function WrapperCard\(/)
    expect(read('src/app/wrappers.qx')).toContain('export { WrapperDiv } from "./wrappers.wrapper-div.qx"')
    expect(read('src/app/wrappers.wrapper-div.qx')).toMatch(/export function WrapperDiv\(/)
    const page = read('src/app/page.qx')
    expect(page).toMatch(/from "\.\/shared\/index\.ts"/)
    expect(page).not.toContain('@shared')
    expect(read('src/app/util.ts')).toMatch(/from "\.\/shared\/badge\/badge\.qx"/)
    // (a catch-all `*` maps what is there; a package stays a package)
    expect(read('src/app/util.ts')).toMatch(/from "\.\.\/environments\/environment(\.ts)?"/)
    expect(read('src/app/util.ts')).not.toContain('../@angular')
    // (a resolver's local alias of a service is the singleton, and its import is the service's path)
    const resolver = read('src/app/route/item-resolve.ts')
    expect(resolver).toContain('import { itemService } from "../service/item.service.ts"')
    expect(resolver).toContain('return itemService.find(')
    // (an unconverted Subject keeps its import from rxjs; asReadonly() is a computed)
    const service = read('src/app/service/item.service.ts')
    expect(service).toMatch(/^import \{ Subject \} from "rxjs"$/m)
    expect(service).toContain('readonly list = computed(() => this.items())')
    expect(service).toMatch(/import \{[^}]*\bcomputed\b[^}]*\} from '@qatjs\/core'/)
    // (a default import stays one)
    expect(read('src/app/routes.js')).toContain('import ItemResolve from "./route/item-resolve.ts"')
  })
})

describe('the converted fixture builds (qatjs migrate, qatjs add, qatjs compress)', () => {
  it('migrate --write-package writes it; the qat/ui components it names added; compress builds it', () => {
    const copy = join(repo, 'packages/toolchain/test/.out/angular-fixture')
    rmSync(copy, { recursive: true, force: true })
    mkdirSync(copy, { recursive: true })
    cpSync(fixture, copy, { recursive: true })
    const m = spawnSync(process.execPath, [qat, 'migrate', copy, '--write-package'], { encoding: 'utf8' })
    expect(m.status).toBe(0)
    expect(m.stdout).toContain('Angular constructs converted automatically')
    expect(existsSync(join(copy, 'src/app/orders/orders.component.ts'))).toBe(false) // (the Angular files replaced go)
    mkdirSync(join(copy, 'node_modules/@qatjs'), { recursive: true })
    for (const [name, dir] of [['qat', 'qat'], ['@qatjs/router', 'router'], ['@qatjs/form', 'form'], ['@qatjs/load', 'load'], ['@qatjs/toolchain', 'toolchain'], ['@qatjs/ui', 'ui']]) symlinkSync(join(repo, 'packages', dir), join(copy, 'node_modules', name), 'dir')
    // (rxjs stays: the timer() the converter leaves to a person still runs on it, 14 D)
    expect(m.stdout).toMatch(/kept [^;]*\brxjs\b[^;]*still imports/)
    symlinkSync(join(repo, 'node_modules/.pnpm/rxjs@7.8.2/node_modules/rxjs'), join(copy, 'node_modules/rxjs'), 'dir')
    // (migrate copied the qat/ui components the templates import, as `qatjs add` does, 14 D)
    expect(m.stdout).toMatch(/qat\/ui: checkbox, menu copied into src\/ui/)
    expect(existsSync(join(copy, 'src/ui/menu/menu.qx')) && existsSync(join(copy, 'src/ui/checkbox/checkbox.qx'))).toBe(true)
    const c = spawnSync(process.execPath, [qat, 'compress'], { encoding: 'utf8', cwd: copy })
    expect(c.status, c.stderr.slice(0, 2000)).toBe(0)
    expect(readFileSync(join(copy, 'dist/index.html'), 'utf8')).toContain('<div id="app"></div>')
  }, 120_000)
})
