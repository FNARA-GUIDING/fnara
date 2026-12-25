import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, resource, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ElementTarget, StudioSlot, Websites } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../../core/api/api';
import { CurrentWorkspace } from '../../../core/workspaces/current-workspace';
import { Badge } from '../../../ui/badge/badge';
import { GRADES } from '../../../ui/element-field/grades';
import { LoadState } from '../../../ui/load-state/load-state';
import { GuideEditor } from '../../guide-editor';
import { choiceOf, lastPage, pageAddress, type PageChoice, rememberPage } from '../studio-page';
import { StudioWait } from '../studio-wait';

let count = 0;

/** "Pick on your site" for one element of the guide: asks for the page, opens it, and says that it waits. */
@Component({
  selector: 'app-studio-pick',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, InputTextModule, LoadState, RouterLink],
  templateUrl: './studio-pick.html',
  host: { class: 'grid gap-3' },
})
export class StudioPick {
  readonly slot = input.required<StudioSlot>();
  /** What the draft has there now. */
  readonly target = input<ElementTarget>();

  private readonly api = inject(Api);
  private readonly editor = inject(GuideEditor);
  private readonly injector = inject(Injector);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly studio = inject(StudioWait);
  private readonly opener = viewChild.required<ElementRef<HTMLButtonElement>>('opener');
  private readonly first = viewChild<ElementRef<HTMLElement>>('first');
  private readonly note = viewChild<ElementRef<HTMLElement>>('note');

  protected readonly id = `studio-pick-${++count}`;
  protected readonly asking = signal(false);
  protected readonly chosen = computed(() => !!this.target()?.selectors.length);
  /** For an element from the page. A typed one is `fragile` with one selector, and nobody has looked at it. */
  protected readonly grade = computed(() => {
    const { selectors = [], grade = 'missing' } = this.target() ?? {};
    const looked = grade === 'stable' || grade === 'usable' || selectors.length > 1 || selectors[0]?.kind === 'role';
    return selectors.length && looked ? GRADES[grade] : null;
  });
  protected readonly archived = computed(() => this.editor.guide()?.stage === 'archived');
  private readonly mine = computed(() => sameSlot(this.studio.slot(), this.slot()));
  private readonly watched = computed(() => sameSlot(this.editor.awaited(), this.slot()));
  /** No pick is put in while the person has to choose between two versions. */
  protected readonly held = computed(() => this.watched() && !!this.editor.conflict());
  protected readonly waiting = computed(() => this.watched() && !this.held() && !this.editor.picks());
  /** A pick arrived, and another one still can. */
  protected readonly looking = computed(() => this.watched() && !this.held() && !!this.editor.picks());
  protected readonly opening = computed(() => this.mine() && this.studio.opening());
  protected readonly problem = computed(() => (this.mine() ? this.studio.problem() : ''));
  protected readonly refused = computed(() => this.typed().problem || (this.mine() ? this.studio.refused() : ''));

  /** Asked for when the form opens, so each time: a website can have been added meanwhile. */
  protected readonly websites = resource({
    params: () => (this.asking() ? true : undefined),
    loader: async ({ abortSignal }) => (await this.api.get<Websites>(this.current.apiPath('/websites'), { signal: abortSignal })).allowed.map(({ origin }) => origin),
  });
  /** What was changed in the form. Without that, the page of the last time, or the first website. */
  private readonly changes = signal<Partial<PageChoice>>({});
  protected readonly choice = computed((): PageChoice => {
    const websites = this.websites.hasValue() ? this.websites.value()! : [];
    const before = choiceOf(lastPage(this.current.id), websites);
    const choice = { website: websites[0] ?? '', subdomain: '', path: '/', ...before, ...this.changes() };
    // Chosen, and removed since: the list shows its first one then.
    return websites.includes(choice.website) ? choice : { ...choice, website: websites[0] ?? '', subdomain: '' };
  });
  private readonly typed = signal({ problem: '' });
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    // The focus goes to the first field when the form is there.
    effect(() => this.first()?.nativeElement.focus());
    // "Stop waiting" goes with its block, and a pick can take away the field that is being typed in.
    let before = { state: '', picks: 0 };
    effect(() => {
      const now = { state: this.held() ? 'held' : this.waiting() ? 'waiting' : this.looking() ? 'looking' : '', picks: this.watched() ? this.editor.picks() : 0 };
      // After a pick, to the words about it: a Space or an Enter does nothing there.
      if (now.picks > before.picks) untracked(() => this.keepFocus(() => this.note()));
      else if (before.state && before.state !== now.state) untracked(() => this.keepFocus(() => this.opener()));
      before = now;
    });
  }

  protected toggle(): void {
    if (this.archived()) return;
    this.asking.update((asking) => !asking);
    this.typed.set({ problem: '' });
    this.studio.refused.set('');
  }

  protected set(change: Partial<PageChoice>): void {
    this.changes.update((changes) => ({ ...changes, ...change }));
    this.typed.set({ problem: '' });
    this.studio.refused.set('');
  }

  protected submit(event: Event): void {
    event.preventDefault();
    // A second press on "Opening…".
    if (this.opening()) return;
    const address = pageAddress(this.choice());
    if ('problem' in address) return this.typed.set(address);
    rememberPage(this.current.id, address.url);
    // Before anything else is awaited: the browser opens a tab only in the press itself.
    void this.studio.open(this.slot(), address.url).then(() => {
      // Another tab of the guide can be open by now. When it did not work, the form stays, to try again.
      if (this.gone || this.studio.refused() || this.studio.problem()) return;
      this.asking.set(false);
      this.keepFocus(() => this.opener());
    });
  }

  protected cancel(): void {
    this.asking.set(false);
    this.opener().nativeElement.focus();
  }

  protected stop(): void {
    this.studio.stop();
  }

  /** When what had the focus is gone with the next drawing. */
  private keepFocus(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(
      () => {
        if (document.activeElement === document.body) target()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}

const sameSlot = (a: StudioSlot | null, b: StudioSlot) => JSON.stringify(a) === JSON.stringify(b);
