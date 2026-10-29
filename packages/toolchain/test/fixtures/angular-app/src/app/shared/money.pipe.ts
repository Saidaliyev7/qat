import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: number, currency = 'AZN'): string {
    return `${value.toFixed(2)} ${currency}`;
  }
}
