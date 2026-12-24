import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { newWorkspaceSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { Workspaces, workspaceUrl } from '../../core/workspaces/workspaces';
import { Callout } from '../../ui/callout/callout';
import { Toasts } from '../../ui/toasts/toasts';

type Field = 'name' | 'website';

/** Asks for a name and an address, makes the workspace and opens it. What is inside the element stands before the button. */
@Component({
  selector: 'app-workspace-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, InputTextModule],
  templateUrl: './workspace-form.html',
})
export class WorkspaceForm {
  private readonly workspaces = inject(Workspaces);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly saving = signal(false);
  protected readonly problem = signal<string | null>(null);
  /** What is wrong with each field. */
  protected readonly wrong = signal<Partial<Record<Field, string>>>({});

  protected async submit(name: string, website: string): Promise<void> {
    if (this.saving()) return;
    this.problem.set(null);
    const parsed = newWorkspaceSchema.safeParse({ name, website });
    if (!parsed.success) {
      return this.explain(parsed.error.issues.map(({ path, message }) => ({ path: String(path[0]), message })));
    }
    this.wrong.set({});
    this.saving.set(true);
    try {
      const { id } = await this.workspaces.create(parsed.data);
      await this.router.navigateByUrl(workspaceUrl(id));
      this.toasts.show('Workspace created');
    } catch (error) {
      this.saving.set(false);
      if (error instanceof ApiFailure && error.fields.length) this.explain(error.fields);
      else this.problem.set(failureMessage(error));
    }
  }

  private explain(fields: { path: string; message: string }[]): void {
    const messageFor = (field: Field) => fields.find(({ path }) => path === field)?.message;
    const website = messageFor('website');
    this.wrong.set({
      ...(messageFor('name') && { name: 'Give the workspace a name.' }),
      ...(website && { website: 'Write the address of your app, like app.acme.com.' }),
    });
    this.host.querySelector<HTMLElement>(this.wrong().name ? '#workspace-name' : '#workspace-website')?.focus();
  }
}
