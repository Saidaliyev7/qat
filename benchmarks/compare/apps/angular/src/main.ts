import { provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { provideRouter, withComponentInputBinding } from '@angular/router'
import { App } from './app/app'
import { Catalog } from './app/pages/catalog'
import { Missing } from './app/pages/missing'

bootstrapApplication(App, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(
      [
        { path: '', component: Catalog },
        { path: 'item/:id', loadComponent: () => import('./app/pages/item').then((m) => m.Item) },
        { path: 'order', loadComponent: () => import('./app/pages/order').then((m) => m.Order) },
        { path: '**', component: Missing },
      ],
      withComponentInputBinding(),
    ),
  ],
}).catch((e) => console.error(e))
