import { ChangeDetectionStrategy, Component, DOCUMENT, DestroyRef, computed, effect, inject, resource } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import type { PublicUpdatesPage } from '@fnara/contracts';
import { PublicApi } from '../../core/api/api';
import { ApiFailure } from '../../core/api/api-failure';
import { environment } from '../../../environments/environment';
import { PageHead } from '../page-head';
import { wordsFor } from '../page-words';

/**
 * The public page with the product updates of a workspace, for anyone. It has the font and the color of the
 * workspace's guides. The list and the single update inside it read `page()`.
 */
@Component({
  selector: 'app-public-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  providers: [PageHead],
  templateUrl: './public-page.html',
  host: { class: 'block min-h-dvh bg-surface' },
})
export class PublicPage {
  private readonly api = inject(PublicApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly head = inject(PageHead);

  private readonly slug = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly path = computed(() => `/v1/updates-pages/${encodeURIComponent(this.slug().get('slug')!)}`);
  readonly url = computed(() => `${location.origin}/updates/${this.slug().get('slug')}`);
  /** The one in the address, or else the one of the browser. The API answers in the main language when it has no such one. */
  private readonly asked = computed(() => this.query().get('language') ?? navigator.language.split('-')[0]!);

  protected readonly loading = resource({
    params: () => ({ path: this.path(), language: this.asked() }),
    loader: ({ params: { path, language }, abortSignal }) => this.api.get<PublicUpdatesPage>(`${path}?language=${encodeURIComponent(language)}`, abortSignal),
  });
  readonly page = computed(() => (this.loading.hasValue() ? this.loading.value() : undefined));
  readonly words = computed(() => wordsFor(this.page()?.language.code ?? navigator.language));
  protected readonly gone = computed(() => {
    const error = this.loading.error();
    return error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input');
  });
  protected readonly languages = computed(() => {
    const { languages, language } = this.page()!;
    return languages.map(({ code }) => ({ code, name: nameOf(code), chosen: code === language.code }));
  });
  readonly feed = computed(() => `${environment.apiUrl}${this.path()}/feed.xml?language=${this.page()!.language.code}`);

  constructor() {
    const root = inject(DOCUMENT).documentElement;
    const { lang, dir } = root;
    effect(() => {
      const language = this.page()?.language;
      root.lang = language?.code ?? this.words().code;
      root.dir = language?.direction ?? this.words().dir;
      if (!language) this.head.set({ title: this.loading.error() ? this.words().gone : this.words().loading });
    });
    inject(DestroyRef).onDestroy(() => Object.assign(root, { lang, dir }));
  }

  protected choose(code: string): void {
    void this.router.navigate([], { queryParams: { language: code } });
  }

  protected retry(): void {
    this.loading.reload();
  }
}

/** In the language itself: `français`. */
function nameOf(code: string): string {
  try {
    return new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
