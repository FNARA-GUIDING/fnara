import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { filter, fromEvent } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Workspaces, websiteName, workspaceUrl } from '../../core/workspaces/workspaces';
import { Avatar } from '../../ui/avatar/avatar';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Logo } from '../../ui/logo/logo';
import { Menu, type MenuEntry } from '../../ui/menu/menu';
import { NewWorkspaceDialog } from '../../workspaces/new-workspace/new-workspace';
import { NoAccess } from '../../workspaces/no-access/no-access';
import { Outside } from '../../workspaces/outside/outside';
import { DOCS, NAVIGATION } from '../pages';
import { Search } from '../search/search';

/** What is around every page of a workspace: the sidebar and the top bar. Below 861 px the sidebar is a drawer. */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, ButtonModule, Icon, LoadState, Logo, Menu, NewWorkspaceDialog, NgTemplateOutlet, NoAccess, Outside, RouterLink, RouterLinkActive, RouterOutlet, Search],
  providers: [CurrentWorkspace],
  templateUrl: './shell.html',
  host: {
    '(document:keydown.control.k)': 'openSearch($event)',
    '(document:keydown.meta.k)': 'openSearch($event)',
  },
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  protected readonly workspaces = inject(Workspaces);
  protected readonly current = inject(CurrentWorkspace);
  private readonly sidebar = viewChild<ElementRef<HTMLElement>>('sidebar');
  private readonly drawerButton = viewChild<ElementRef<HTMLElement>>('drawerButton');

  protected readonly navigation = NAVIGATION;
  protected readonly docs = DOCS;
  protected readonly websiteName = websiteName;
  protected readonly drawerOpen = signal(false);
  /** A page with `data: { flush: true }` reaches the edges and pads itself. */
  protected readonly flush = signal(false);
  protected readonly searching = signal(false);
  protected readonly creating = signal(false);
  protected readonly name = computed(() => this.auth.account()?.name ?? '');
  protected readonly email = computed(() => this.auth.account()?.email ?? '');
  /** Undefined until it is known. */
  protected readonly waiting = computed(() => (this.current.waiting.hasValue() ? this.current.waiting.value()?.count : undefined));

  protected readonly switcher = computed<MenuEntry[][]>(() => [
    (this.workspaces.mine.hasValue() ? (this.workspaces.mine.value() ?? []) : []).map(({ id, name }) => ({
      label: name,
      icon: 'window' as const,
      current: id === this.current.id,
      run: () => void this.router.navigateByUrl(workspaceUrl(id)),
    })),
    [
      { label: 'All workspaces', icon: 'grid', run: () => void this.router.navigateByUrl('/workspaces') },
      { label: 'New workspace', icon: 'plus', run: () => this.creating.set(true) },
    ],
  ]);
  protected readonly accountMenu: MenuEntry[][] = [
    [
      { label: 'Your account', icon: 'user', run: () => void this.router.navigateByUrl('/account') },
      { label: 'Sign out', icon: 'signOut', run: () => void this.auth.signOut() },
    ],
  ];

  /** Of the page that is shown, without filters and the like. */
  private path = '';

  constructor() {
    effect(() => {
      if (this.current.workspace()) this.workspaces.remember(this.current.id);
    });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(({ urlAfterRedirects }) => {
        this.drawerOpen.set(false);
        this.searching.set(false);
        let route = this.router.routerState.snapshot.root;
        while (route.firstChild && !route.data['flush']) route = route.firstChild;
        this.flush.set(!!route.data['flush']);
        // A teammate may have changed something too. Not for every letter of a search, which only changes what is after `?`.
        const path = urlAfterRedirects.split('?')[0]!;
        if (path !== this.path) this.current.waiting.reload();
        this.path = path;
      });
    // An open drawer keeps the page behind it out of reach, which would stay so on a wide screen.
    fromEvent(matchMedia('(min-width: 861px)'), 'change')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.drawerOpen.set(false));
  }

  protected openDrawer(): void {
    this.drawerOpen.set(true);
    afterNextRender(() => this.sidebar()?.nativeElement.querySelector('button')?.focus(), { injector: this.injector });
  }

  protected closeDrawer(): void {
    if (!this.drawerOpen()) return;
    this.drawerOpen.set(false);
    afterNextRender(() => this.drawerButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected openSearch(event?: Event): void {
    // Also where it cannot open now: the browser would go to its address bar.
    event?.preventDefault();
    if (this.current.workspace() && !document.querySelector('dialog[open]')) this.searching.set(true);
  }
}
