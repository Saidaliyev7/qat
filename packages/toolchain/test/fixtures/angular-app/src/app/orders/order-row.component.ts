import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { OrdersService, Order } from '../shared/orders.service';

@Component({
  selector: 'app-order-row',
  template: `<span [class.big]="big">{{ label }}</span> <button type="button" (click)="cancel()">Cancel</button>`,
})
export class OrderRowComponent implements OnChanges {
  @Input({ required: true }) order!: Order;
  @Output() cancelled = new EventEmitter<string>();
  private orders = inject(OrdersService);
  label = '';
  big = false;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['order']) {
      this.label = `${this.order.status} (${this.order.lines})`;
      this.big = this.order.total > 100;
    }
  }
  cancel() {
    this.orders.cancel(this.order.id).subscribe(() => this.cancelled.emit(this.order.id));
  }
}
