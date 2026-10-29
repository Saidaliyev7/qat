import { HttpInterceptorFn } from '@angular/common/http';

export const apiInterceptor: HttpInterceptorFn = (req, next) => next(req.clone({ url: `/api${req.url}`, setHeaders: { accept: 'application/json' } }));
