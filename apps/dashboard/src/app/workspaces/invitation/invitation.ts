import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { InvitationAnswer, Workspace } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { AuthService } from '../../core/auth/auth.service';
import { Workspaces, workspaceUrl } from '../../core/workspaces/workspaces';
import { Callout } from '../../ui/callout/callout';
import { Logo } from '../../ui/logo/logo';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';

const TOKEN = 'fnara.invitation';

/**
 * Where the link of an invitation email leads: `/invitation#token=…`. The token waits in this tab while the person signs in,
 * and leaves the address at once, so that it gets into no history, server log or shared link.
 */
@Component({
  selector: 'app-invitation',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, Logo, PageHeader, Panel, RouterLink],
  templateUrl: './invitation.html',
  host: { class: 'mx-auto block max-w-[720px] px-5 py-12' },
})
export class InvitationPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly workspaces = inject(Workspaces);
  protected readonly auth = inject(AuthService);

  protected readonly token = signal<string | null>(null);
  protected readonly ready = signal(false);
  protected readonly joining = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly comeBack = { returnUrl: '/invitation' };

  constructor() {
    // Another invitation can be opened in the same tab.
    inject(ActivatedRoute).fragment.subscribe((fragment) => {
      const given = new URLSearchParams(fragment ?? '').get('token');
      if (given) {
        sessionStorage.setItem(TOKEN, given);
        this.problem.set(null);
        void this.router.navigateByUrl('/invitation', { replaceUrl: true });
      }
      this.token.set(sessionStorage.getItem(TOKEN));
    });
    void this.auth.whenReady().then(() => this.ready.set(true));
  }

  protected async accept(token: string): Promise<void> {
    if (this.joining()) return;
    this.problem.set(null);
    this.joining.set(true);
    try {
      const { id, name } = await this.api.post<Workspace>('/v1/invitations/accept', { token } satisfies InvitationAnswer);
      sessionStorage.removeItem(TOKEN);
      this.workspaces.mine.reload();
      await this.router.navigateByUrl(workspaceUrl(id));
      this.toasts.show(`You joined ${name}`);
    } catch (error) {
      this.problem.set(failureMessage(error));
      // An answer can get lost after they joined, and then the invitation is used.
      this.workspaces.mine.reload();
      this.joining.set(false);
    }
  }
}
