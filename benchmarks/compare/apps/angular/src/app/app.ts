import { Component, inject } from '@angular/core'
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router'
import { Favs } from './favs'

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <header>
      <a routerLink="/" routerLinkActive ariaCurrentWhenActive="page" [routerLinkActiveOptions]="{ exact: true }">Catalog</a>
      <a routerLink="/order" routerLinkActive ariaCurrentWhenActive="page">Order</a>
      <span class="favs">
        Favorites: <b id="favs">{{ favs.count() }}</b>
      </span>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
})
export class App {
  readonly favs = inject(Favs)
}
