import { DecimalPipe } from '@angular/common'
import { Component, computed, inject, resource, signal } from '@angular/core'
import { RouterLink } from '@angular/router'
import { api } from '../api'
import { Favs } from '../favs'

@Component({
  imports: [RouterLink, DecimalPipe],
  template: `
    <div class="tools">
      <input id="search" type="search" placeholder="Search" aria-label="Search" [value]="q()" (input)="q.set($any($event.target).value)" />
      <select id="sort" aria-label="Sort by" [value]="by()" (change)="by.set($any($event.target).value)">
        <option value="name">Name</option>
        <option value="price">Price</option>
      </select>
      <span id="count">{{ rows().length }} items</span>
    </div>
    @if (items.isLoading()) {
      <p id="loading">Loading…</p>
    }
    @for (it of rows(); track it.id) {
      <div class="row" [attr.data-id]="it.id">
        <a class="name" [routerLink]="['/item', it.id]">{{ it.name }}</a>
        <span>{{ it.city }}</span>
        <span class="price">{{ it.price | number: '1.2-2' }}</span>
        <button class="fav" aria-label="Favorite" [attr.aria-pressed]="favs.ids().includes(it.id) ? 'true' : 'false'" (click)="favs.toggle(it.id)">★</button>
      </div>
    }
  `,
})
export class Catalog {
  readonly favs = inject(Favs)
  readonly items = resource({ loader: ({ abortSignal }) => api.items(abortSignal) })
  readonly q = signal('')
  readonly by = signal('name')
  readonly rows = computed(() =>
    (this.items.value() ?? [])
      .filter((x) => x.name.toLowerCase().includes(this.q().toLowerCase()))
      .sort((a, b) => (this.by() === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
  )
}
