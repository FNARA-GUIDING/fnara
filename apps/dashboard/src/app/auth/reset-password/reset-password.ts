import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService } from '../../core/auth/auth.service';
import { MIN_PASSWORD_LENGTH } from '../../core/auth/password';
import { Callout } from '../../ui/callout/callout';
import { Toasts } from '../../ui/toasts/toasts';
import { AuthPage } from '../auth-page/auth-page';

/** Where the link of "Forgot your password?" leads. Supabase reads the sign-in from the address before this page is ready. */
@Component({
  selector: 'app-reset-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthPage, ButtonModule, Callout, InputTextModule, ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.html',
})
export class ResetPassword {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  /** With an old link, somebody can still be signed in here with another account. Its password must not change. */
  private readonly refused = new URLSearchParams(inject(ActivatedRoute).snapshot.fragment ?? '').has('error');

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly password = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)] });
  protected readonly ready = signal(false);
  protected readonly usable = computed(() => !this.refused && this.auth.isAuthenticated());
  protected readonly email = computed(() => this.auth.account()?.email ?? '');
  protected readonly loading = signal(false);
  protected readonly wrong = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    void this.auth.whenReady().then(() => this.ready.set(true));
  }

  protected async submit(): Promise<void> {
    if (this.loading()) return;
    this.wrong.set(this.password.invalid);
    this.error.set(this.password.invalid ? `Choose a password with at least ${MIN_PASSWORD_LENGTH} characters.` : null);
    if (this.password.invalid) return;
    this.loading.set(true);
    const { error } = await this.auth.setPassword(this.password.value);
    this.loading.set(false);
    if (error) return this.error.set(error);
    await this.router.navigateByUrl('/');
    this.toasts.show('Your new password is saved');
  }
}
