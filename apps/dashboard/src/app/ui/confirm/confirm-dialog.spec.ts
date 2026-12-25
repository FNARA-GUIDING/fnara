import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Confirm } from './confirm';
import { ConfirmDialog } from './confirm-dialog';

const question = { title: 'Delete?', text: 'It is gone for good.', action: 'Delete' };

describe('ConfirmDialog', () => {
  // jsdom has no modal dialogs. The browser sends `close` some time after the closing, so the tests send it themselves.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  const open = async () => {
    const fixture = TestBed.createComponent(ConfirmDialog);
    const confirm = TestBed.inject(Confirm);
    const render = () => TestBed.inject(ApplicationRef).whenStable();
    const answer = confirm.ask(question);
    await render();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    return { confirm, dialog, render, answer, closeArrives: () => dialog.dispatchEvent(new Event('close')) };
  };

  it('answers no when the browser closes it', async () => {
    const { dialog, answer, closeArrives } = await open();
    dialog.open = false;
    closeArrives();
    expect(await answer).toBe(false);
  });

  it('does not take a late close for the answer to the same question asked again', async () => {
    const { confirm, render, closeArrives } = await open();
    confirm.answer(false);
    await render();
    void confirm.ask(question);
    closeArrives();
    expect(confirm.question()).toBe(question);
  });
});
