import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, resource, signal, viewChild } from '@angular/core';
import type { Invitation, Member, MemberRole } from '@fnara/contracts';
import { newInvitationSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { AuthService } from '../../core/auth/auth.service';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Workspaces } from '../../core/workspaces/workspaces';
import { Avatar } from '../../ui/avatar/avatar';
import { Badge } from '../../ui/badge/badge';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';

/** Who belongs to the workspace, and who is invited. Editors see the members, and can leave. */
@Component({
  selector: 'app-team-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, Badge, ButtonModule, Callout, DatePipe, InputTextModule, LoadState, Panel],
  templateUrl: './team.html',
  host: { class: 'contents' },
})
export class TeamSettings {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly workspaces = inject(Workspaces);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
  private readonly emailField = viewChild<ElementRef<HTMLInputElement>>('email');

  protected readonly members = resource({
    loader: ({ abortSignal }) => this.api.get<Member[]>(this.current.apiPath('/members'), { signal: abortSignal }),
  });
  /** Only owners may read them. */
  protected readonly invitations = resource({
    params: () => (this.current.isOwner() ? this.current.id : undefined),
    loader: ({ abortSignal }) => this.api.get<Invitation[]>(this.current.apiPath('/invitations'), { signal: abortSignal }),
  });
  protected readonly me = computed(() => this.auth.account()?.id);
  /** The API refuses to let the last owner go, so this page does not offer it. */
  protected readonly oneOwner = computed(() => this.members.hasValue() && this.members.value()!.filter(({ role }) => role === 'owner').length === 1);
  protected readonly roles: Record<MemberRole, string> = { owner: 'Owner', editor: 'Editor' };
  /** One change at a time. */
  protected readonly busy = signal(false);
  protected readonly wrongEmail = signal<string | null>(null);
  protected readonly problem = signal<string | null>(null);

  protected expired({ expiresAt }: Invitation): boolean {
    return Date.parse(expiresAt) <= Date.now();
  }

  protected async invite(email: string, role: string): Promise<void> {
    const parsed = newInvitationSchema.safeParse({ email: email.trim(), role });
    this.wrongEmail.set(parsed.success ? null : 'Write an email address, like sara@acme.com.');
    if (!parsed.success) return this.emailField()?.nativeElement.focus();
    const sent = await this.change(() => this.api.post(this.current.apiPath('/invitations'), parsed.data), `Invitation sent to ${parsed.data.email}`);
    const field = this.emailField()?.nativeElement;
    if (sent && field) field.value = '';
  }

  protected resend({ id, email }: Invitation): Promise<boolean> {
    return this.change(() => this.api.post(this.current.apiPath(`/invitations/${id}/resend`)), `Invitation sent again to ${email}. The link from before stops working.`);
  }

  protected async cancel({ id, email }: Invitation): Promise<void> {
    const agreed = await this.confirm.ask({ title: 'Cancel this invitation?', text: `The link that ${email} received stops working.`, action: 'Cancel invitation', danger: true });
    if (agreed) await this.change(() => this.api.delete(this.current.apiPath(`/invitations/${id}`)), 'Invitation cancelled');
  }

  protected async changeRole(member: Member, list: HTMLSelectElement): Promise<void> {
    const role = list.value as MemberRole;
    const mine = member.accountId === this.me();
    const agreed =
      !mine ||
      (await this.confirm.ask({
        title: 'Give up your owner role?',
        text: 'You will no longer manage members and keys, or delete the workspace. Only another owner can give the role back.',
        action: 'Become an editor',
      }));
    const saved = agreed && (await this.change(() => this.api.patch(this.current.apiPath(`/members/${member.accountId}`), { role }), `${member.name} is now an ${role}`));
    if (!saved) list.value = member.role;
    // The pages for owners go away.
    else if (mine) this.workspaces.mine.reload();
  }

  protected async remove({ accountId, name }: Member): Promise<void> {
    const agreed = await this.confirm.ask({
      title: `Remove ${name}?`,
      text: 'They can no longer open this workspace. What they made stays.',
      action: 'Remove member',
      danger: true,
    });
    if (agreed) await this.change(() => this.api.delete(this.current.apiPath(`/members/${accountId}`)), `${name} is removed`);
  }

  protected async leave(): Promise<void> {
    const agreed = await this.confirm.ask({
      title: `Leave ${this.current.workspace()?.name ?? 'this workspace'}?`,
      text: 'You can only come back when an owner invites you. What you made stays.',
      action: 'Leave workspace',
      danger: true,
    });
    if (!agreed || !(await this.change(() => this.api.post(this.current.apiPath('/leave')), 'You left the workspace', false))) return;
    await this.workspaces.moveOn(this.current.id);
  }

  private async change(work: () => Promise<unknown>, done: string, reload = true): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.problem.set(null);
    let ok = true;
    try {
      await work();
      this.toasts.show(done);
    } catch (error) {
      ok = false;
      if (error instanceof ApiFailure && error.fields.some(({ path }) => path === 'email')) this.wrongEmail.set('Write an email address, like sara@acme.com.');
      else this.problem.set(failureMessage(error));
    }
    // Also after a refusal: a teammate may have been first, and an invitation is saved when only its email failed.
    if (reload || !ok) {
      this.members.reload();
      this.invitations.reload();
    }
    this.busy.set(false);
    return ok;
  }
}
