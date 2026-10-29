import { Component, computed, inject, signal } from '@angular/core';
import { AsyncPipe, CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatMenuModule } from '@angular/material/menu';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { OrdersService } from '../shared/orders.service';
import { MoneyPipe } from '../shared/money.pipe';
import { PAGE_SIZE } from '../shared/page-size';
import { OrderRowComponent } from './order-row.component';
import { HighlightDirective } from '../shared/highlight.directive';
import { timer } from 'rxjs';

@Component({
  selector: 'app-orders',
  imports: [AsyncPipe, CurrencyPipe, DatePipe, FormsModule, MatCardModule, MatTableModule, MatMenuModule, MatCheckboxModule, TranslatePipe, RouterLink, MoneyPipe, OrderRowComponent, HighlightDirective],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.css',
})
export class OrdersComponent {
  private orders = inject(OrdersService);
  readonly pageSize = inject(PAGE_SIZE);
  status = signal('open');
  showArchived = false;
  query = '';
  rows$ = this.orders.list('open');
  count = computed(() => this.status().length);
  columns = ['id', 'total'];

  ngOnInit() {
    timer(30000).subscribe(() => this.refresh());
  }
  refresh() {
    this.rows$ = this.orders.list(this.status());
  }
  pick(status: string) {
    this.status.set(status);
    this.refresh();
  }
}
