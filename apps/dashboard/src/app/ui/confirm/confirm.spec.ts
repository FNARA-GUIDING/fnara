import { TestBed } from '@angular/core/testing';
import { Confirm } from './confirm';

const question = { title: 'Delete?', text: 'It is gone for good.', action: 'Delete' };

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
});
