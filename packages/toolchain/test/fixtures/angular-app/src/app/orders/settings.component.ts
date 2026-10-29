import { Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SessionService } from '../shared/session.service';

@Component({
  selector: 'app-settings',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="save()">
      <input type="email" name="email" formControlName="email" />
      @if (form.get('email')?.errors?.required) { <small>Required</small> }
      @if (form.get('email')?.errors?.email) { <small>Not an email</small> }
      <input type="text" name="name" formControlName="name" />
      <textarea [formControl]="note"></textarea>
      <button type="submit" [disabled]="form.invalid">Save</button>
    </form>
    <p>{{ saved }}</p>
  `,
})
export class SettingsComponent {
  private session = inject(SessionService);
  saved = '';
  note = new FormControl('');
  form = new FormGroup({
    email: new FormControl('', [Validators.required, Validators.email]),
    name: new FormControl(this.session.current()?.name ?? '', [Validators.minLength(2)]),
  });

  save() {
    if (this.form.invalid) return;
    this.saved = `${this.form.value.email} ${this.note.value}`;
    this.note.reset();
  }
}
