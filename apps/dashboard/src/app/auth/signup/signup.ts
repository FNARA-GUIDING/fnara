import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService } from '../../core/auth/auth.service';
import { MIN_PASSWORD_LENGTH } from '../../core/auth/password';
import { safeReturnUrl } from '../../core/auth/return-url';
import { Callout } from '../../ui/callout/callout';
import { AuthPage } from '../auth-page/auth-page';

@Component({
  selector: 'app-signup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, AuthPage, ButtonModule, Callout, InputTextModule],
  templateUrl: './signup.html',
})
export class Signup {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly minLength = MIN_PASSWORD_LENGTH;
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmationSent = signal(false);
  /** From the first try on, so nobody is told off while typing. */
  private readonly showWrong = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/\S/)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
  });

  protected isWrong(field: 'name' | 'email' | 'password'): boolean {
    return this.showWrong() && this.form.controls[field].invalid;
  }

  async submit(): Promise<void> {
    if (this.loading()) return;
    if (this.form.invalid) {
      this.showWrong.set(true);
      const { name, email } = this.form.controls;
      return this.error.set(
        name.invalid || email.invalid ? 'Enter your name and a work email.' : `Choose a password with at least ${MIN_PASSWORD_LENGTH} characters.`,
      );
    }
    this.loading.set(true);
    this.error.set(null);
    const { name, email, password } = this.form.getRawValue();
    const result = await this.auth.signUp(name.trim(), email, password);
    this.loading.set(false);
    if (result.error) return this.error.set(result.error);
    if (result.needsConfirmation) return this.confirmationSent.set(true);
    await this.router.navigateByUrl(safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')));
  }
}
