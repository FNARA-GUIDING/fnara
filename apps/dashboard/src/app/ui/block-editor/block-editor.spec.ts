import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Block } from '@fnara/contracts';
import { Toasts } from '../toasts/toasts';
import { BlockEditor } from './block-editor';

const title: Block = { type: 'heading', id: 'title', text: 'Welcome' };
const next: Block = { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } };

describe('BlockEditor', () => {
  let fixture: ComponentFixture<BlockEditor>;
  const el = () => fixture.nativeElement as HTMLElement;

  const show = async (blocks: Block[], inputs: Record<string, unknown> = {}) => {
    fixture = TestBed.createComponent(BlockEditor);
    for (const [name, value] of Object.entries({ blocks, tour: true, ...inputs })) fixture.componentRef.setInput(name, value);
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
    expect(fixture.componentInstance.blocks()).toEqual([{ ...title, text: 'Hello' }, next]);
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
    expect(fixture.componentInstance.blocks()).toEqual([{ ...next, action: { type: 'open_page', url: '/bookings', newTab: false } }]);

    await enter('block-next-action', 'start_flow', 'change');
    await enter('block-next-guide', 'g2', 'change');
    expect(fixture.componentInstance.blocks()).toEqual([{ ...next, action: { type: 'start_flow', flowId: 'g2' } }]);
  });

  it('offers the next step only in tours', async () => {
    await show([{ ...next, action: { type: 'done' } }], { tour: false });
    await open('next');
    const offered = [...el().querySelectorAll<HTMLOptionElement>('#block-next-action option')].map((option) => option.value);
    expect(offered).toEqual(['done', 'close', 'open_page', 'start_flow']);
  });

  it('refuses a video from another site', async () => {
    await show([{ type: 'video', id: 'clip', url: '' }]);
    await open('clip');
    expect(el().querySelector('.field-error')).toBeNull();
    await enter('block-clip-url', 'https://vimeo.com/1');
    expect(el().querySelector('.field-error')?.textContent).toBe('Only YouTube addresses work here.');
    await enter('block-clip-url', 'https://youtu.be/dQw4w9WgXcQ');
    expect(el().querySelector('.field-error')).toBeNull();
  });

  it('adds blocks that can be saved, and pictures only when one can be chosen', async () => {
    await show([title]);
    expect(await menu('Button')).toEqual(['Title', 'Text', 'Video', 'Button', 'Line']);
    const added = fixture.componentInstance.blocks()[1]!;
    expect(added).toMatchObject({ type: 'button', label: '', action: { type: 'next' } });
    expect(added.id).toMatch(/^[\w-]{1,64}$/);

    fixture.destroy();
    await show([title], { choosePicture: async () => 'https://files.example/a.png' });
    await menu('Picture');
    expect(fixture.componentInstance.blocks()[1]).toMatchObject({ type: 'image', url: 'https://files.example/a.png' });
  });

  it('puts a removed block back in its place without losing later changes', async () => {
    await show([title, { type: 'divider', id: 'line' }, next]);
    await open('line');
    [...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Remove'))!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.blocks()).toEqual([title, next]);

    await open('title');
    await enter('block-title-text', 'Hello');
    TestBed.inject(Toasts).undo();
    expect(fixture.componentInstance.blocks().map((b) => b.id)).toEqual(['title', 'line', 'next']);
    expect(fixture.componentInstance.blocks()[0]).toMatchObject({ text: 'Hello' });
  });

  it('stops at 20 blocks', async () => {
    await show(Array.from({ length: 20 }, (_, i) => ({ type: 'divider', id: `line-${i}` }) as Block));
    expect([...el().querySelectorAll('button')].find((b) => b.textContent!.includes('Add block'))!.disabled).toBe(true);
  });
});
