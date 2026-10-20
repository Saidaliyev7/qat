import { Component, input, output, signal, VERSION } from '@angular/core'

@Component({
  selector: 'app-rating',
  template: `
    <span class="rating" [attr.data-angular]="version">
      @if (label()) {
        <em class="label">{{ label() }}</em>
      }
      @for (i of stars(); track i) {
        <button [class.on]="i <= (hover() || value())" (mouseenter)="hover.set(i)" (mouseleave)="hover.set(0)" (click)="rate.emit(i)" [attr.aria-label]="i + ' stars'">★</button>
      }
    </span>
  `,
})
export class RatingComponent {
  value = input(0)
  max = input(5)
  label = input('')
  rate = output<number>()
  hover = signal(0)
  version = VERSION.full
  stars = () => Array.from({ length: this.max() }, (_, i) => i + 1)
}
