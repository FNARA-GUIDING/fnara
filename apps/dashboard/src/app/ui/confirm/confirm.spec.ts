import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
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
});
