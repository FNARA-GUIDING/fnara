import { lookRow } from './needs-look';

const guide = { guideId: 'g', guideName: 'Welcome' };

describe('what needs a look', () => {
  it('leads to the tab where it is repaired', () => {
    expect(lookRow({ ...guide, type: 'missing_element', part: { id: 's', name: 'Open the menu' }, people: 1 })).toMatchObject({
      heading: 'Welcome',
      text: 'The element for “Open the menu” was not on the page for 1 person.',
      page: 'guides/g',
    });
    expect(lookRow({ ...guide, type: 'no_views' }).page).toBe('guides/g/audience');
    expect(lookRow({ ...guide, type: 'outdated_translation', languages: ['fr', 'ar'] })).toMatchObject({ text: 'The text changed after it was translated to French and Arabic.', page: 'guides/g/languages' });
  });
});
