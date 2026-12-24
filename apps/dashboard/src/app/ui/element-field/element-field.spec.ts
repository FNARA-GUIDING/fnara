import { TestBed } from '@angular/core/testing';
import type { ElementTarget } from '@fnara/contracts';
import { ElementField } from './element-field';

describe('ElementField', () => {
  const show = async (target: ElementTarget | null) => {
    const fixture = TestBed.createComponent(ElementField);
    fixture.componentRef.setInput('target', target);
    await fixture.whenStable();
    return fixture;
  };

  it('names the element in words when it can, and says how safe it is', async () => {
    const fixture = await show({
      selectors: [
        { kind: 'css', value: '#new-trip' },
        { kind: 'role', value: 'button', name: 'New trip' },
      ],
      grade: 'fragile',
    });
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('“New trip” button');
    expect(text).toContain('Fragile');
  });

  it('asks for an element when a draft has none', async () => {
    for (const target of [null, { selectors: [], grade: 'missing' } as ElementTarget]) {
      const fixture = await show(target);
      expect(fixture.nativeElement.textContent).toContain('Choose an element');
      const picked = vi.fn();
      fixture.componentInstance.pick.subscribe(picked);
      fixture.nativeElement.querySelector('button').click();
      expect(picked).toHaveBeenCalledTimes(1);
    }
  });
});
