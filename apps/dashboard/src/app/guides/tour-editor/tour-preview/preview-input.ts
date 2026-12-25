import type { PreviewInput, ReleaseSettings, TourContent } from '@fnara/contracts';

/** The draft of a tour as the preview takes it. An old or unfinished draft can lack parts. */
export function previewInput(
  guideId: string,
  content: TourContent | undefined,
  stepId: string | undefined,
  { theme, languages }: Pick<ReleaseSettings, 'theme' | 'languages'>,
  language: string,
): PreviewInput {
  return {
    flow: {
      id: guideId,
      type: 'tour',
      content: {
        showProgress: !!content?.showProgress,
        showBack: !!content?.showBack,
        steps: (content?.steps ?? []).map((step) => ({ ...step, placement: step.placement ?? 'center', size: step.size ?? 'medium', blocks: step.blocks ?? [] })),
      },
    },
    stepId: stepId ?? '',
    theme,
    // As in a release. Translations of the draft are not edited here yet.
    languages: { main: languages.main, translations: languages.others.map((other) => ({ ...other, texts: {} })) },
    language,
  };
}
