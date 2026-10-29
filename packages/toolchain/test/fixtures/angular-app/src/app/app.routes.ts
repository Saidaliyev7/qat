import { Routes } from '@angular/router';
import { inject } from '@angular/core';
import { map } from 'rxjs/operators';
import { SessionService } from './shared/session.service';
import { orderResolver } from './orders/order.resolver';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./orders/orders.component').then((m) => m.OrdersComponent) },
  { path: 'orders/:id', loadComponent: () => import('./orders/order.component').then((m) => m.OrderComponent), resolve: { order: orderResolver } },
  { path: 'settings', loadComponent: () => import('./orders/settings.component').then((m) => m.SettingsComponent), canActivate: [() => inject(SessionService).signedIn.pipe(map((on) => on))] },
  { path: 'old', redirectTo: '' },
  { path: '**', redirectTo: '' },
];
