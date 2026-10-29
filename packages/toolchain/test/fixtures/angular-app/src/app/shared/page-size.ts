import { InjectionToken } from '@angular/core';

export const PAGE_SIZE = new InjectionToken<number>('PAGE_SIZE', { providedIn: 'root', factory: () => 20 });
