import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { workspaceChangeSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Workspaces, websiteName } from '../../core/workspaces/workspaces';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';

/** The name of the workspace, and the end of it. */
@Component({
  selector: 'app-general-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, InputTextModule, Panel, RouterLink],
  templateUrl: './general.html',
  host: { class: 'contents' },
})
export class GeneralSettings {
  private readonly api = inject(Api);
  private readonly workspaces = inject(Workspaces);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
  private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('name');

  /** Once, so that a list that is loaded again does not take away what somebody types. */
  protected readonly startName = this.current.workspace()?.name ?? '';
  protected readonly websiteName = websiteName;
  protected readonly saving = signal(false);
  protected readonly deleting = signal(false);
  protected readonly wrongName = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly deleteProblem = signal<string | null>(null);

  protected async rename(name: string): Promise<void> {
    if (this.saving()) return;
    this.problem.set(null);
    const parsed = workspaceChangeSchema.safeParse({ name });
    this.wrongName.set(!parsed.success);
    if (!parsed.success) return this.nameField().nativeElement.focus();
    this.saving.set(true);
    try {
      await this.workspaces.rename(this.current.id, parsed.data.name);
      this.toasts.show('Name saved');
    } catch (error) {
      this.problem.set(failureMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const name = this.current.workspace()?.name;
    if (!name || this.deleting()) return;
    const agreed = await this.confirm.ask({
      title: 'Delete this workspace?',
      text: 'Its guides, articles, product updates, people and results are deleted for everyone in the team. Your sites stop showing guides. This cannot be undone.',
      action: 'Delete workspace',
      danger: true,
      typeToConfirm: name,
    });
    if (!agreed) return;
    this.deleteProblem.set(null);
    this.deleting.set(true);
    try {
      await this.api.delete(this.current.apiPath(''));
    } catch (error) {
      this.deleteProblem.set(failureMessage(error));
      this.deleting.set(false);
      return;
    }
    await this.workspaces.moveOn(this.current.id);
    this.toasts.show('Workspace deleted');
  }
}
