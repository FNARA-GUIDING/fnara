import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Confirm } from './confirm';

const question = { title: 'Delete?', text: 'It is gone for good.', action: 'Delete' };

@Component({ template: '' })
class Blank {}

describe('Confirm', () => {
  it('gives the answer and closes', async () => {
    const confirm = TestBed.inject(Confirm);
    const yes = confirm.ask(question);
    expect(confirm.question()).toEqual(question);
    confirm.answer(true);
    expect(await yes).toBe(true);
    expect(confirm.question()).toBeNull();
  });

  it('answers no to a question that another one replaces', async () => {
    const confirm = TestBed.inject(Confirm);
    const first = confirm.ask(question);
    const second = confirm.ask({ ...question, title: 'Archive?' });
    expect(await first).toBe(false);
    expect(confirm.question()?.title).toBe('Archive?');
    confirm.answer(true);
    expect(await second).toBe(true);
  });

  it('answers no when a navigation starts, before it has ended', async () => {
    let go!: (yes: boolean) => void;
    const slow = () => new Promise<boolean>((resolve) => (go = resolve));
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'next', component: Blank, canActivate: [slow] }])] });
    const confirm = TestBed.inject(Confirm);
    const answer = confirm.ask(question);
    const navigation = TestBed.inject(Router).navigateByUrl('/next');
    expect(await answer).toBe(false);
    expect(confirm.question()).toBeNull();
    await expect.poll(() => go).toBeDefined();
    go(true);
    expect(await navigation).toBe(true);
  });

  it('keeps a question that a guard asks during a navigation', async () => {
    const guard = () => TestBed.inject(Confirm).ask(question);
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'next', component: Blank, canActivate: [guard] }])] });
    const confirm = TestBed.inject(Confirm);
    const navigation = TestBed.inject(Router).navigateByUrl('/next');
    await expect.poll(() => confirm.question()).toEqual(question);
    confirm.answer(true);
    expect(await navigation).toBe(true);
  });

  it('answers no when a navigation ends, to what was asked while it was under way', async () => {
    let go!: (yes: boolean) => void;
    const slow = () => new Promise<boolean>((resolve) => (go = resolve));
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'next', component: Blank, canActivate: [slow] }])] });
    const confirm = TestBed.inject(Confirm);
    const navigation = TestBed.inject(Router).navigateByUrl('/next');
    await expect.poll(() => go).toBeDefined();
    const answer = confirm.ask(question);
    go(true);
    expect(await navigation).toBe(true);
    expect(confirm.question()).toBeNull();
    expect(await answer).toBe(false);
  });

  it('keeps a question that was asked during a navigation which is then cancelled', async () => {
    let go!: (yes: boolean) => void;
    const slow = () => new Promise<boolean>((resolve) => (go = resolve));
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'next', component: Blank, canActivate: [slow] }])] });
    const confirm = TestBed.inject(Confirm);
    const navigation = TestBed.inject(Router).navigateByUrl('/next');
    await expect.poll(() => go).toBeDefined();
    const answer = confirm.ask(question);
    go(false);
    expect(await navigation).toBe(false);
    expect(confirm.question()).toEqual(question);
    confirm.answer(true);
    expect(await answer).toBe(true);
  });

  it('keeps the question of a canDeactivate guard whose navigation another one replaces', async () => {
    const answers: boolean[] = [];
    const guard = async () => {
      const yes = await TestBed.inject(Confirm).ask(question);
      answers.push(yes);
      return yes;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Blank, canDeactivate: [guard] },
          { path: 'next', component: Blank },
          { path: 'other', component: Blank },
        ]),
      ],
    });
    const confirm = TestBed.inject(Confirm);
    const router = TestBed.inject(Router);
    // Only a page that is shown can be left.
    await RouterTestingHarness.create();
    await router.navigateByUrl('/');
    const first = router.navigateByUrl('/next');
    await expect.poll(() => confirm.question()).toEqual(question);
    const second = router.navigateByUrl('/other');
    expect(await first).toBe(false);
    await expect.poll(() => answers).toEqual([false]);
    await expect.poll(() => confirm.question()).toEqual(question);
    confirm.answer(true);
    expect(await second).toBe(true);
    expect(router.url).toBe('/other');
  });
});
