import { Component, inject, signal } from '@angular/core'
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms'
import { api } from '../api'

@Component({
  imports: [ReactiveFormsModule],
  template: `
    <h1>Order</h1>
    <form novalidate [formGroup]="form" (ngSubmit)="submit()">
      <label>
        Name
        <input id="name" formControlName="name" />
        @if (shown('name')) {
          <span class="error" data-for="name">Enter your name</span>
        }
      </label>
      <label>
        Email
        <input id="email" type="email" formControlName="email" />
        @if (taken()) {
          <span class="error" data-for="email">{{ taken() }}</span>
        } @else if (shown('email')) {
          <span class="error" data-for="email">Enter an email address</span>
        }
      </label>
      <label>
        Quantity
        <input id="qty" type="number" formControlName="qty" />
        @if (shown('qty')) {
          <span class="error" data-for="qty">From 1 to 10</span>
        }
      </label>
      <button id="submit" [disabled]="busy()">Place the order</button>
    </form>
    @if (done() > 0) {
      <p id="done">Order #{{ done() }} placed</p>
    }
  `,
})
export class Order {
  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.pattern(/^\S+@\S+\.\S+$/)]],
    qty: [1, [Validators.required, Validators.min(1), Validators.max(10)]],
  })
  readonly tried = signal(false)
  readonly busy = signal(false)
  readonly done = signal(0)
  readonly taken = signal('')

  shown(field: 'name' | 'email' | 'qty') {
    return this.tried() && this.form.controls[field].invalid
  }
  async submit() {
    this.tried.set(true)
    this.taken.set('')
    if (this.form.invalid) return
    this.busy.set(true)
    try {
      this.done.set((await api.order(this.form.getRawValue())).id)
    } catch (x: any) {
      if (x.status !== 422) throw x
      this.taken.set(x.body.errors.email ?? '')
    } finally {
      this.busy.set(false)
    }
  }
}
