import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Guide, TourStep } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { AuthService } from '../../core/auth/auth.service';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Toasts } from '../../ui/toasts/toasts';
import { GuideEditor } from '../guide-editor';
import { newStep } from './steps';
import { TourEditor } from './tour-editor';

const step = (id: string): TourStep => ({ ...newStep(), id, blocks: [{ type: 'heading', id: `${id}-title`, text: id }, { type: 'divider', id: `${id}-line` }] });
const guide = (steps: TourStep[]) => ({ id: 'g', name: 'Tour', type: 'tour', stage: 'draft', revision: 1, draft: { content: { showProgress: true, showBack: true, steps } } }) as unknown as Guide;

// For the preview beside the editor.
const settings = { theme: { accentColor: '#000000', fontFamily: 'serif', radius: 0 }, languages: { main: { code: 'en', direction: 'ltr' }, others: [] } };

/**
 * Another draft takes the place of this one while the tab is open, without a toast of its own that would replace the
 * one with Undo. So only the editor can take that Undo away.
 */
describe('TourEditor, when the draft is replaced', () => {
  let fixture: ComponentFixture<TourEditor>;
  let editor: GuideEditor;
  const el = () => fixture.nativeElement as HTMLElement;
  const press = async (selector: string) => {
    el().querySelector<HTMLElement>(selector)!.click();
    await fixture.whenStable();
  };
  /** Their version must not hold what was deleted here: that alone would take Undo away. */
  const replace = async (...theirs: TourStep[]) => {
    localStorage.clear();
    editor.open(guide(theirs));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        GuideEditor,
        { provide: Api, useValue: { get: async (path: string) => (path === '/release-settings' ? settings : []), put: () => new Promise(() => undefined) } },
        { provide: AuthService, useValue: { account: () => ({ id: 'me' }) } },
        { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path, waiting: { reload: () => true } } },
      ],
    });
    editor = TestBed.inject(GuideEditor);
    editor.open(guide([step('a'), step('b'), step('c')]));
    fixture = TestBed.createComponent(TourEditor);
    await fixture.whenStable();
  });

  it('takes the Undo of a deleted step away', async () => {
    await press('[aria-label="Delete step"]');
    expect(TestBed.inject(Toasts).current()?.text).toBe('Step 1 deleted');
    await replace(step('b'), step('other'));
    expect(TestBed.inject(Toasts).current()).toBeNull();
  });

  it('takes the Undo of a removed block away', async () => {
    await press('app-block-editor li > button');
    [...el().querySelectorAll('button')].find((button) => button.textContent!.trim() === 'Remove')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(Toasts).current()?.text).toBe('Block removed');
    // The same step, so that only the replaced draft tells the block editor that this is another message.
    await replace({ ...step('a'), blocks: [{ type: 'divider', id: 'new' }] }, step('other'));
    expect(TestBed.inject(Toasts).current()).toBeNull();
  });
});
