import { Injectable, computed, effect, signal } from '@angular/core'

@Injectable({ providedIn: 'root' })
export class Favs {
  readonly ids = signal<number[]>(this.read())
  readonly count = computed(() => this.ids().length)

  constructor() {
    effect(() => localStorage.setItem('favs', JSON.stringify(this.ids())))
  }
  toggle(id: number) {
    this.ids.update((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  }
  private read(): number[] {
    try {
      return JSON.parse(localStorage.getItem('favs') ?? '[]')
    } catch {
      return []
    }
  }
}
