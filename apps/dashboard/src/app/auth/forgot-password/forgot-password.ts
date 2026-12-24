import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService } from '../../core/auth/auth.service';
import { Callout } from '../../ui/callout/callout';
import { AuthPage } from '../auth-page/auth-page';

/** Sends a link to choose a new password. Says the same for every address, with an account or without. */
@Component({
  selector: 'app-forgot-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthPage, ButtonModule, Callout, InputTextModule, ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.html',
})
export class ForgotPassword {
  private readonly auth = inject(AuthService);

  protected readonly email = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] });
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly wrong = signal(false);
  protected readonly sent = signal(false);

  protected async submit(): Promise<void> {
    if (this.loading()) return;
    this.wrong.set(this.email.invalid);
    this.error.set(this.email.invalid ? 'Enter your email.' : null);
    if (this.email.invalid) return;
    this.loading.set(true);
    const answered = await this.auth.sendPasswordLink(this.email.value);
    this.loading.set(false);
    if (answered) this.sent.set(true);
    else this.error.set('We could not reach the server. Check your connection and try again.');
  }
}
