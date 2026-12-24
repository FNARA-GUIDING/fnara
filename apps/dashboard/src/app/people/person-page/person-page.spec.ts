import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, type ParamMap, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Confirm } from '../../ui/confirm/confirm';
import { PersonPage } from './person-page';

// Without the template. The browser tests have the page as people use it.
describe('PersonPage', () => {
  /** Anna's page, loaded. */
  const open = async () => {
    const params = new BehaviorSubject<ParamMap>(convertToParamMap({ userId: 'anna' }));
    const profile = { id: 'anna', externalId: 'u-anna', traits: { name: 'Anna' }, guides: [] };
    const api = { get: vi.fn(async () => profile), post: vi.fn(async () => {}), delete: vi.fn(async () => {}) };
    let answer!: (yes: boolean) => void;
    const ask = vi.fn<(question: { title: string }) => Promise<boolean>>(() => new Promise((resolve) => (answer = resolve)));
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: params, snapshot: { paramMap: params.value } } },
        { provide: Api, useValue: api },
        { provide: Confirm, useValue: { ask } },
        { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path, url: (page: string) => page } },
        { provide: Router, useValue: { navigateByUrl: vi.fn() } },
      ],
    });
    const page = TestBed.runInInjectionContext(() => new PersonPage());
    await TestBed.inject(ApplicationRef).whenStable();
    return { page, params, api, ask, answer: (yes: boolean) => answer(yes) };
  };

  for (const what of ['delete', 'reset'] as const) {
    it(`does not ${what} when it shows another person by the time of the yes`, async () => {
      const { page, params, api, ask, answer } = await open();
      const done = what === 'delete' ? page['delete']() : page['reset']({ id: 'tour', name: 'Tour' } as never);
      expect(ask.mock.calls[0]![0].title).toContain('Anna');
      params.next(convertToParamMap({ userId: 'bob' }));
      answer(true);
      await done;
      expect(api.delete).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
    });

    // The old buttons are on screen until the next render.
    it(`asks nothing about ${what} before the person it shows now is loaded`, async () => {
      const { page, params, ask } = await open();
      params.next(convertToParamMap({ userId: 'bob' }));
      void (what === 'delete' ? page['delete']() : page['reset']({ id: 'tour', name: 'Tour' } as never));
      expect(ask).not.toHaveBeenCalled();
    });
  }
});
