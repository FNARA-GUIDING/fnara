import type { ReleaseSettings, TourContent } from '@fnara/contracts';
import { previewInput } from './preview-input';

const settings: Pick<ReleaseSettings, 'theme' | 'languages'> = {
  theme: { accentColor: '#000000', fontFamily: 'serif', radius: 4 },
  languages: { main: { code: 'en', direction: 'ltr' }, others: [{ code: 'ar', direction: 'rtl' }] },
};

describe('previewInput', () => {
  it('gives the languages as a release has them', () => {
    expect(previewInput('g', undefined, undefined, settings, 'ar')).toEqual({
      flow: { id: 'g', type: 'tour', content: { showProgress: false, showBack: false, steps: [] } },
      stepId: '',
      theme: settings.theme,
      languages: { main: { code: 'en', direction: 'ltr' }, translations: [{ code: 'ar', direction: 'rtl', texts: {} }] },
      language: 'ar',
    });
  });

  it('fills in what an unfinished step lacks, and leaves the draft as it is', () => {
    const draft = { steps: [{ id: 'a' }] } as unknown as TourContent;
    const { flow } = previewInput('g', draft, 'a', settings, 'en');
    expect(flow.content).toMatchObject({ steps: [{ id: 'a', placement: 'center', size: 'medium', blocks: [] }] });
    expect(draft.steps).toEqual([{ id: 'a' }]);
  });
});
