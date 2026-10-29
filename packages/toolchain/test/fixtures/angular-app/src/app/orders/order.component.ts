import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Order } from '../shared/orders.service';

@Component({
  selector: 'app-order',
  template: `
    @if (order(); as o) {
      <h1>Order {{ o.id }}</h1>
      <p>{{ o.total }}</p>
      <button type="button" (click)="back()">Back</button>
    }
  `,
})
export class OrderComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  order = signal<Order | null>(null);

  ngOnInit() {
    this.route.data.subscribe(({ order }) => this.order.set(order));
  }
  back() {
    this.router.navigate(['/']);
  }
}
