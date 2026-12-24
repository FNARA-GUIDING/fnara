import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../core/auth/auth.service';
import { PageHeader } from '../../ui/page-header/page-header';

@Component({
  selector: 'app-dash',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, PageHeader],
  templateUrl: './dash.html',
})
export class Dash {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly signingOut = signal(false);

  async signOut(): Promise<void> {
    this.signingOut.set(true);
    await this.auth.signOut();
    await this.router.navigateByUrl('/signin');
  }
}
