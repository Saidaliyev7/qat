import { Component, inject } from '@angular/core';
import { RouterOutlet, RouterLink } from '@angular/router';
import { SessionService } from './shared/session.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  template: `
    <header>
      <a routerLink="/">Orders</a>
      @if (session.signedIn | async) {
        <a routerLink="/settings">Settings</a>
      } @else {
        <button type="button" (click)="session.signIn('ada')">Sign in</button>
      }
    </header>
    <router-outlet />
  `,
  styles: [':host { display: block; }'],
})
export class AppComponent {
  session = inject(SessionService);
}
