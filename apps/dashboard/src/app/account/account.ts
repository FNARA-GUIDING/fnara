import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService } from '../core/auth/auth.service';
import { MIN_PASSWORD_LENGTH } from '../core/auth/password';
import { Callout } from '../ui/callout/callout';
import { PageHeader } from '../ui/page-header/page-header';
import { Panel } from '../ui/panel/panel';
import { Toasts } from '../ui/toasts/toasts';
import { Outside } from '../workspaces/outside/outside';

/** The name and password of whoever is signed in. */
@Component({
  selector: 'app-account',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, InputTextModule, Outside, PageHeader, Panel, ReactiveFormsModule, RouterLink],
  templateUrl: './account.html',
})
export class AccountPage {
  private readonly auth = inject(AuthService);
  private readonly toasts = inject(Toasts);
  private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('name');

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  /** Once, so that what somebody types stays when the sign-in is renewed. */
  protected readonly startName = this.auth.account()?.name ?? '';
  protected readonly email = this.auth.account()?.email ?? '';
  protected readonly wrongName = signal(false);
  protected readonly savingName = signal(false);
  protected readonly nameProblem = signal<string | null>(null);

  protected readonly passwords = inject(FormBuilder).nonNullable.group({
    current: ['', [Validators.required]],
    next: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
  });
  protected readonly showWrong = signal(false);
  protected readonly savingPassword = signal(false);
  protected readonly passwordProblem = signal<string | null>(null);

  protected async rename(typed: string): Promise<void> {
    if (this.savingName()) return;
    const name = typed.trim();
    this.nameProblem.set(null);
    this.wrongName.set(!name);
    if (!name) return this.nameField().nativeElement.focus();
    this.savingName.set(true);
    const { error } = await this.auth.rename(name);
    this.savingName.set(false);
    if (error) this.nameProblem.set(error);
    else this.toasts.show('Name saved');
  }

  protected async changePassword(): Promise<void> {
    if (this.savingPassword()) return;
    this.showWrong.set(true);
    this.passwordProblem.set(null);
    const { current, next } = this.passwords.controls;
    if (current.invalid) return this.passwordProblem.set('Enter your current password.');
    if (next.invalid) return this.passwordProblem.set(`Choose a new password with at least ${MIN_PASSWORD_LENGTH} characters.`);
    this.savingPassword.set(true);
    const { error } = await this.auth.changePassword(current.value, next.value);
    this.savingPassword.set(false);
    if (error) return this.passwordProblem.set(error);
    this.passwords.reset();
    this.showWrong.set(false);
    this.toasts.show('Password changed');
  }
}
