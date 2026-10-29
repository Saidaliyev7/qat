import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface Order { id: string; total: number; status: string; placed: string; lines: number }

@Injectable({ providedIn: 'root' })
export class OrdersService {
  constructor(private http: HttpClient) {}

  list(status: string): Observable<Order[]> {
    const params = new HttpParams().set('status', status);
    return this.http.get<{ orders: Order[] }>('/orders', { params }).pipe(map((r) => r.orders));
  }
  get(id: string): Observable<Order> {
    return this.http.get<Order>(`/orders/${id}`);
  }
  cancel(id: string): Observable<void> {
    return this.http.delete<void>(`/orders/${id}`);
  }
}
