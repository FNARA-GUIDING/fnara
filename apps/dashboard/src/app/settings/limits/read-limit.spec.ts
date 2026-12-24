import { readLimit } from './read-limit';

const read = (value: string, badInput = false) => readLimit({ value, validity: { badInput } as ValidityState }, 1000);

describe('a limit that somebody types', () => {
  it('is a whole number from 1, or nothing', () => {
    expect(read('3')).toBe(3);
    expect(read('1000')).toBe(1000);
    expect(read(' ')).toBeUndefined();
    for (const wrong of ['0', '-1', '1.5', '1001']) expect(read(wrong)).toBeNull();
  });

  it('is not "no limit" when the browser could not read it', () => expect(read('', true)).toBeNull());
});
