import { DecimalPipe } from '@angular/common'
import { Component, inject, input, resource } from '@angular/core'
import { RouterLink } from '@angular/router'
import { api } from '../api'
import { Favs } from '../favs'

@Component({
  imports: [RouterLink, DecimalPipe],
  template: `
    @if (item.isLoading()) {
      <p id="loading">Loading…</p>
    } @else if (item.value(); as it) {
      <h1>{{ it.name }}</h1>
      <p>{{ it.about }}</p>
      <p>{{ it.city }} · {{ it.price | number: '1.2-2' }}</p>
      <button id="add" [attr.aria-pressed]="favs.ids().includes(it.id) ? 'true' : 'false'" (click)="favs.toggle(it.id)">★ Favorite</button>
    }
    <p><a class="back" routerLink="/">Back to the catalog</a></p>
  `,
})
export class Item {
  readonly favs = inject(Favs)
  readonly id = input.required<string>()
  readonly item = resource({ params: () => this.id(), loader: ({ params, abortSignal }) => api.item(params, abortSignal) })
}
