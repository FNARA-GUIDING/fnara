import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../core/auth/auth.service';
import { Logo } from '../../ui/logo/logo';

/** The frame of the pages for people who are signed in and in no workspace. */
@Component({
  selector: 'app-outside',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Logo],
  templateUrl: './outside.html',
  host: { class: 'mx-auto block max-w-[720px] px-5 py-12' },
})
export class Outside {
  protected readonly auth = inject(AuthService);
}
