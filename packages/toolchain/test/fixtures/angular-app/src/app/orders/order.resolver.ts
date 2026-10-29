import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { OrdersService } from '../shared/orders.service';
import { Order } from '../shared/orders.service';

export const orderResolver: ResolveFn<Order> = (route) => inject(OrdersService).get(route.params['id']);
