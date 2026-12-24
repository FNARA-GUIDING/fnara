import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, type ParamMap, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Confirm } from '../../ui/confirm/confirm';
import { PersonPage } from './person-page';

// Without the template. The browser tests have the page as people use it.
describe('PersonPage', () => {
  for (const what of ['delete', 'reset'] as const) {
    it(`does not ${what} when it shows another person by the time of the yes`, async () => {
      const params = new BehaviorSubject<ParamMap>(convertToParamMap({ userId: 'anna' }));
      const api = { get: vi.fn(async () => ({})), post: vi.fn(async () => {}), delete: vi.fn(async () => {}) };
      let answer!: (yes: boolean) => void;
      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: { paramMap: params, snapshot: { paramMap: params.value } } },
          { provide: Api, useValue: api },
          { provide: Confirm, useValue: { ask: () => new Promise<boolean>((resolve) => (answer = resolve)) } },
          { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path, url: (page: string) => page } },
          { provide: Router, useValue: { navigateByUrl: vi.fn() } },
        ],
      });
      const page = TestBed.runInInjectionContext(() => new PersonPage());
      const done = what === 'delete' ? page['delete']() : page['reset']({ id: 'tour', name: 'Tour' } as never);
      params.next(convertToParamMap({ userId: 'bob' }));
      answer(true);
      await done;
      expect(api.delete).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
    });
  }
});
