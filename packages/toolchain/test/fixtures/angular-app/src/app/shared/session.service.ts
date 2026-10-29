import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, map, tap } from 'rxjs/operators';

export interface User { name: string }

@Injectable({ providedIn: 'root' })
export class SessionService {
  private http = inject(HttpClient);
  private userSubject = new BehaviorSubject<User | null>(null);
  user = this.userSubject.asObservable().pipe(distinctUntilChanged());
  signedIn = this.user.pipe(map((u) => !!u));

  restore(): Observable<User> {
    return this.http.get<User>('/session').pipe(tap((u) => this.userSubject.next(u)));
  }
  signIn(name: string): void {
    this.userSubject.next({ name });
  }
  current(): User | null {
    return this.userSubject.getValue();
  }
}
