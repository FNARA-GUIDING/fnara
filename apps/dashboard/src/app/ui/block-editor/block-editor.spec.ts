import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Block } from '@fnara/contracts';
import type { ChosenPicture } from '../picture-dialog/picture-dialog';
import { Toasts } from '../toasts/toasts';
import { BlockEditor } from './block-editor';

const title: Block = { type: 'heading', id: 'title', text: 'Welcome' };
const next: Block = { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } };

/** Two steps that share one editor, as in the screens for a guide. */
@Component({ imports: [BlockEditor], templateUrl: './block-editor.host.html' })
class Host {
  readonly steps = { a: signal<Block[]>([title, next]), b: signal<Block[]>([{ type: 'divider', id: 'line' }]) };
  readonly step = signal<'a' | 'b' | null>('a');
  readonly choosePicture = signal<(() => Promise<ChosenPicture | null>) | undefined>(undefined);
}

describe('BlockEditor', () => {
  let fixture: ComponentFixture<unknown>;
  const editor = () => fixture.componentInstance as BlockEditor;
  const el = () => fixture.nativeElement as HTMLElement;

  const show = async (blocks: Block[], inputs: Record<string, unknown> = {}) => {
    fixture = TestBed.createComponent(BlockEditor);
    for (const [name, value] of Object.entries({ message: 'm', blocks, tour: true, ...inputs })) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  };
  const open = async (id: string) => {
    el().querySelector<HTMLElement>(`#block-${id}`)!.click();
    await fixture.whenStable();
  };
  const enter = async (id: string, value: string, event = 'input') => {
    const field = el().querySelector<HTMLInputElement>(`#${id}`)!;
    field.value = value;
    field.dispatchEvent(new Event(event));
    await fixture.whenStable();
  };
  const remove = async (id: string) => {
    await open(id);
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Remove'))!.click();
    await fixture.whenStable();
  };
  const showHost = async () => {
    const created = TestBed.createComponent(Host);
    fixture = created;
    await fixture.whenStable();
    return created.componentInstance;
  };
  const menu = async (label: string) => {
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Add block'))!.click();
    await fixture.whenStable();
    const items = [...document.querySelectorAll<HTMLElement>('.p-menu-item-link')];
    items.find((item) => item.textContent!.trim() === label)?.click();
    await fixture.whenStable();
    return items.map((item) => item.textContent!.trim());
  };

  it('changes one block and leaves the list it was given alone', async () => {
    const given = [title, next];
    await show(given);
    await open('title');
    await enter('block-title-text', 'Hello');
    expect(editor().blocks()).toEqual([{ ...title, text: 'Hello' }, next]);
    expect(given[0]).toBe(title);
  });

  it('starts a new action with its own fields only', async () => {
    await show([next], { guides: [{ id: 'g2', name: 'Second' }] });
    await open('next');
    await enter('block-next-action', 'open_page', 'change');
    await enter('block-next-page', 'bookings');
    expect(el().querySelector('.field-error')?.textContent).toContain('Use a path like /bookings');
    await enter('block-next-page', '/bookings');
    expect(el().querySelector('.field-error')).toBeNull();
    expect(editor().blocks()).toEqual([{ ...next, action: { type: 'open_page', url: '/bookings', newTab: false } }]);

    await enter('block-next-action', 'start_flow', 'change');
    await enter('block-next-guide', 'g2', 'change');
    expect(editor().blocks()).toEqual([{ ...next, action: { type: 'start_flow', flowId: 'g2' } }]);
  });

  it('offers the next step only in tours', async () => {
    await show([{ ...next, action: { type: 'done' } }], { tour: false });
    await open('next');
    const offered = [...el().querySelectorAll<HTMLOptionElement>('#block-next-action option')].map((option) => option.value);
    expect(offered).toEqual(['done', 'close', 'open_page', 'start_flow']);
  });

  it('keeps a chosen guide that is not in the list, and says when there is none to choose', async () => {
    const start: Block = { ...next, action: { type: 'start_flow', flowId: 'gone' } } as Block;
    await show([start]);
    await open('next');
    const select = () => el().querySelector<HTMLSelectElement>('#block-next-guide')!;
    expect(select().value).toBe('gone');
    expect(el().textContent).toContain('There is no other guide to start yet.');
    fixture.componentRef.setInput('guides', [{ id: 'g2', name: 'Second' }]);
    await fixture.whenStable();
    expect(select().value).toBe('gone');
    expect(el().textContent).not.toContain('There is no other guide to start yet.');
    expect(editor().blocks()).toEqual([start]);
  });

  it('refuses a video from another site', async () => {
    await show([{ type: 'video', id: 'clip', url: '' }]);
    await open('clip');
    expect(el().querySelector('.field-error')).toBeNull();
    await enter('block-clip-url', 'https://vimeo.com/1');
    expect(el().querySelector('.field-error')?.textContent).toBe('Use the address of a YouTube video that starts with https://');
    // The right site, without what the contract asks for.
    for (const almost of ['www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtu.be/dQw4w9WgXcQ', 'http://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/@tidemark', 'https://www.youtube.com/playlist?list=PL1234567890']) {
      await enter('block-clip-url', almost);
      expect(el().querySelector('.field-error')?.textContent).toBe('Use the address of a YouTube video that starts with https://');
    }
    await enter('block-clip-url', 'https://youtu.be/dQw4w9WgXcQ');
    expect(el().querySelector('.field-error')).toBeNull();
  });

  it('adds blocks that can be saved, and pictures only when one can be chosen', async () => {
    await show([title]);
    expect(await menu('Button')).toEqual(['Title', 'Text', 'Video', 'Button', 'Line']);
    const added = editor().blocks()[1]!;
    expect(added).toMatchObject({ type: 'button', label: '', action: { type: 'next' } });
    expect(added.id).toMatch(/^[\w-]{1,64}$/);

    fixture.destroy();
    await show([title], { choosePicture: async () => ({ assetId: 'a', url: 'https://files.example/a.png', alt: 'A boat' }) });
    await menu('Picture');
    expect(editor().blocks()[1]).toMatchObject({ type: 'image', url: 'https://files.example/a.png', alt: 'A boat' });
  });

  it('takes the address and the description of the picture that replaces one', async () => {
    const choosePicture = vi.fn().mockResolvedValue({ assetId: 'a', url: 'https://files.example/b.png', alt: '' });
    await show([{ type: 'image', id: 'pic', url: 'https://files.example/a.png', alt: 'A boat' }], { choosePicture });
    await open('pic');
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Replace picture'))!.click();
    await fixture.whenStable();
    expect(editor().blocks()).toEqual([{ type: 'image', id: 'pic', url: 'https://files.example/b.png', alt: '' }]);
  });

  it('puts a removed block back in its place without losing later changes', async () => {
    await show([title, { type: 'divider', id: 'line' }, next]);
    await remove('line');
    expect(editor().blocks()).toEqual([title, next]);

    await open('title');
    await enter('block-title-text', 'Hello');
    TestBed.inject(Toasts).undo();
    expect(editor().blocks().map((b) => b.id)).toEqual(['title', 'line', 'next']);
    expect(editor().blocks()[0]).toMatchObject({ text: 'Hello' });
  });

  it('stops at 20 blocks', async () => {
    await show(Array.from({ length: 20 }, (_, i) => ({ type: 'divider', id: `line-${i}` }) as Block));
    expect([...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Add block'))!.disabled).toBe(true);
  });

  it.each(['b', null] as const)('takes Undo away when the step changes to %s', async (step) => {
    const host = await showHost();
    const toasts = TestBed.inject(Toasts);
    await remove('title');
    expect(toasts.current()?.text).toBe('Block removed');

    host.step.set(step);
    await fixture.whenStable();
    expect(toasts.current()).toBeNull();
    expect(host.steps.a()).toEqual([next]);
    expect(host.steps.b()).toEqual([{ type: 'divider', id: 'line' }]);
  });

  it('leaves the toast of someone else alone when it closes', async () => {
    const host = await showHost();
    const toasts = TestBed.inject(Toasts);
    await remove('title');
    toasts.show('Saved');
    host.step.set(null);
    await fixture.whenStable();
    expect(toasts.current()?.text).toBe('Saved');
  });

  it('keeps Undo when the same message is loaded again, unless the block is back', async () => {
    const host = await showHost();
    const toasts = TestBed.inject(Toasts);
    await remove('title');
    host.steps.a.set([{ ...next }]);
    await fixture.whenStable();
    expect(toasts.current()).not.toBeNull();
    host.steps.a.set([title, next]);
    await fixture.whenStable();
    expect(toasts.current()).toBeNull();
  });

  it('takes Undo away when another block fills the last place', async () => {
    await show(Array.from({ length: 20 }, (_, i) => ({ type: 'divider', id: `line-${i}` }) as Block));
    await remove('line-3');
    expect(TestBed.inject(Toasts).current()).not.toBeNull();
    await menu('Line');
    expect(editor().blocks()).toHaveLength(20);
    expect(TestBed.inject(Toasts).current()).toBeNull();
  });

  it.each(['b', null] as const)('drops a picture that is chosen after the step changed to %s', async (step) => {
    const host = await showHost();
    const picture: Block = { type: 'image', id: 'pic', url: '', alt: '' };
    let choose!: (picture: ChosenPicture) => void;
    const chosen = new Promise<ChosenPicture>((resolve) => (choose = resolve));
    host.choosePicture.set(() => chosen);
    // A copied step can hold the same ids.
    host.steps.a.set([picture]);
    host.steps.b.set([picture]);
    await fixture.whenStable();
    await open('pic');
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Choose picture'))!.click();

    host.step.set(step);
    await fixture.whenStable();
    choose({ assetId: 'a', url: 'https://files.example/a.png', alt: 'A boat' });
    await chosen;
    await fixture.whenStable();
    expect(host.steps.a()).toEqual([picture]);
    expect(host.steps.b()).toEqual([picture]);
    expect(TestBed.inject(Toasts).current()?.text).toBe('The picture was not added, because the content changed meanwhile.');
  });

  it('writes nowhere when the block is removed while its picture is being chosen', async () => {
    let choose!: (picture: ChosenPicture) => void;
    const chosen = new Promise<ChosenPicture>((resolve) => (choose = resolve));
    await show([title, { type: 'image', id: 'pic', url: '', alt: '' }], { choosePicture: () => chosen });
    await open('pic');
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Choose picture'))!.click();
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Remove'))!.click();
    await fixture.whenStable();
    choose({ assetId: 'a', url: 'https://files.example/a.png', alt: 'A boat' });
    await chosen;
    await fixture.whenStable();
    expect(editor().blocks()).toEqual([title]);
  });

  it('says when a picture could not be added, until the next try', async () => {
    const choosePicture = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ assetId: 'a', url: 'https://files.example/a.png', alt: '' });
    await show([], { choosePicture });
    await menu('Picture');
    expect(el().querySelector('[role=alert]')?.textContent).toBe('The picture could not be added. Try again.');
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Choose picture'))!.click();
    await fixture.whenStable();
    expect(el().querySelector('[role=alert]')).toBeNull();
    expect(editor().blocks()[0]).toMatchObject({ url: 'https://files.example/a.png' });
  });
});
