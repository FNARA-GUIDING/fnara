import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Logo } from '../../ui/logo/logo';

/** The frame of the pages for people who are not signed in. */
@Component({
  selector: 'app-auth-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Logo],
  templateUrl: './auth-page.html',
  host: { class: 'grid min-h-dvh min-[821px]:grid-cols-[minmax(320px,1fr)_1.1fr]' },
})
export class AuthPage {
  readonly heading = input.required<string>();
  readonly text = input.required<string>();

  /** An example of a tour. */
  protected readonly stops = ['Welcome', 'Create a project', 'Invite your team', 'Ready to go'];
}
