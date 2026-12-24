import { ChangeDetectionStrategy, Component, Injector, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { distinctUntilChanged, filter, map, skip } from 'rxjs';
import { Confirm } from './ui/confirm/confirm';
import { ConfirmDialog } from './ui/confirm/confirm-dialog';
import { ToastView } from './ui/toasts/toast';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialog, RouterOutlet, ToastView],
  templateUrl: './app.html',
})
export class App {
  /** The dialog is loaded with the first question. */
  protected readonly confirm = inject(Confirm);

  constructor() {
    const injector = inject(Injector);
    // The link that was pressed is often gone on the next page. The heading tells screen readers where they are now.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        map((event) => event.urlAfterRedirects.split(/[?#]/)[0]),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => afterNextRender(focusHeading, { injector }));
  }
}

function focusHeading(): void {
  const heading = document.querySelector<HTMLElement>('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.style.outline = 'none';
  heading.focus({ preventScroll: true });
}
