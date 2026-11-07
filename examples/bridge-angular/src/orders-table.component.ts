// A standalone Angular component on Angular Material's table: what a Qat page shows through
// @qatjs/bridge-angular/island. Signal inputs (rows, picked), an output (select), projected content.
import { Component, input, output } from '@angular/core'
import { MatTableModule } from '@angular/material/table'

export interface Order {
  id: string
  name: string
  total: number
}

@Component({
  selector: 'orders-table',
  imports: [MatTableModule],
  template: `
    <table mat-table [dataSource]="rows()">
      <ng-container matColumnDef="id"><th mat-header-cell *matHeaderCellDef>Order</th><td mat-cell *matCellDef="let o">{{ o.id }}</td></ng-container>
      <ng-container matColumnDef="name"><th mat-header-cell *matHeaderCellDef>Customer</th><td mat-cell *matCellDef="let o">{{ o.name }}</td></ng-container>
      <ng-container matColumnDef="total"><th mat-header-cell *matHeaderCellDef>Total</th><td mat-cell *matCellDef="let o">{{ o.total }}</td></ng-container>
      <tr mat-header-row *matHeaderRowDef="columns"></tr>
      <tr mat-row *matRowDef="let o; columns: columns" [class.picked]="o.id === picked()" (click)="select.emit(o)"></tr>
    </table>
    <footer><ng-content /></footer>
  `,
})
export class OrdersTable {
  rows = input<Order[]>([])
  picked = input('')
  select = output<Order>()
  columns = ['id', 'name', 'total']
}
