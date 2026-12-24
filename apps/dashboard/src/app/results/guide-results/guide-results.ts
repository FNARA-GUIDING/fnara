import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource } from '@angular/core';
import type { ElementResult, GuideResults } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { GuideEditor } from '../../guides/guide-editor';
import { statusOf } from '../../guides/guide-status';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Stats, type Stat } from '../../ui/stats/stats';
import { type Bar, Bars } from '../bars/bars';
import { ChartPanel } from '../chart-panel/chart-panel';
import { daysInAddress } from '../days';
import { DaysPicker } from '../days-picker/days-picker';
import { change, completion, count, people } from '../numbers';
import { SurveyRepliesList } from '../survey-replies/survey-replies';
import { questionFigures } from './question-figures';

/** Why there are no numbers, by what the badge of the guide says. */
const NO_NUMBERS = {
  draft: 'Numbers show up here after you publish this guide and somebody sees it.',
  scheduled: 'This guide has not started yet. Numbers show up here as soon as somebody sees it.',
  published: 'Numbers show up here as soon as somebody sees this guide on your site.',
  paused: 'This guide is paused, so nobody sees it now. Resume it to get new numbers.',
  archived: 'This guide is archived, so nobody sees it now.',
};

const withLost = (parts: ElementResult[]): Bar[] =>
  parts.map(({ lost, ...part }) => ({ ...part, warning: lost ? `Its element was not on the page for ${people(lost)}.` : undefined }));

/** The Results tab: who saw this guide, and how far they got. */
@Component({
  selector: 'app-guide-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Bars, ChartPanel, DaysPicker, EmptyState, LoadState, Panel, Stats, SurveyRepliesList],
  templateUrl: './guide-results.html',
  host: { class: 'grid min-w-0 gap-5' },
})
export class GuideResultsTab {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);

  protected readonly guideId = computed(() => this.editor.guide()!.id);
  protected readonly days = daysInAddress();
  protected readonly results = resource({
    params: () => ({ id: this.guideId(), days: this.days() }),
    loader: ({ params: { id, days }, abortSignal }) => this.api.get<GuideResults>(this.current.apiPath(`/guides/${id}/results`), { query: { days: String(days) }, signal: abortSignal }),
  });
  /** The last answer stays while another period loads, so the page does not jump. */
  protected readonly shown = linkedSignal<GuideResults | undefined, GuideResults | undefined>({
    source: () => (this.results.hasValue() ? this.results.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });

  protected readonly stats = computed((): Stat[] => {
    const { type, seen, completed, closed } = this.shown()!;
    return [
      { label: 'Saw it', value: count(seen.now), ...change(seen) },
      // Nobody can complete a resource center.
      ...(type === 'resource_center'
        ? []
        : [
            { label: 'Completed it', value: count(completed.now), ...change(completed) },
            { label: 'Completion', ...completion(completed, seen) },
          ]),
      // Neither good nor bad, so without the arrow.
      { label: 'Closed it', value: count(closed.now), note: change(closed).note },
    ];
  });
  /** What people did inside the guide, except in a survey. */
  protected readonly chart = computed((): { heading: string; text: string; kind: string; bars: Bar[] } | null => {
    const results = this.shown()!;
    switch (results.type) {
      case 'tour':
        return { heading: 'Steps', text: 'How many people saw each step.', kind: 'Step', bars: withLost(results.steps) };
      case 'checklist':
        return { heading: 'Items', text: 'How many people finished each item.', kind: 'Item', bars: results.items };
      case 'hotspot':
        return { heading: 'Hotspots', text: 'How many people opened each hotspot.', kind: 'Hotspot', bars: withLost(results.hotspots) };
      case 'resource_center':
        // The same guide can be in two sections.
        return { heading: 'What people clicked', text: 'Most used first.', kind: 'Link', bars: results.items.map(({ sectionId, ...item }) => ({ ...item, id: `${sectionId} ${item.id}` })) };
      default:
        return null;
    }
  });
  protected readonly questions = computed(() => {
    const results = this.shown()!;
    return results.type === 'survey' ? results.questions.map((question) => ({ ...question, ...questionFigures(question) })) : [];
  });
  /** Nothing at all: an element that is never there can keep everybody from seeing the guide, and that has to show. */
  protected readonly empty = computed(() => {
    const { seen, completed, closed } = this.shown()!;
    const parts = [...(this.chart()?.bars ?? []), ...this.questions()] as Partial<Bar>[];
    return !seen.now && !completed.now && !closed.now && !parts.some(({ people, warning }) => people || warning);
  });
  protected readonly why = computed(() => NO_NUMBERS[statusOf(this.editor.guide()!)]);
}
