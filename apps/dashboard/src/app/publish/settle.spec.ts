import type { ItemProblems } from '@fnara/contracts';
import { describe, expect, it } from 'vitest';
import { settle } from './settle';

const problem = (itemId: string): ItemProblems => ({ itemId, name: itemId.toUpperCase(), problems: [{ path: '', message: 'No.' }] });

/** Answers one list per call, and says what it was asked. */
function checks(...answers: string[][]) {
  const asked: string[][] = [];
  const check = async (ids: string[]) => {
    asked.push(ids);
    return (answers[asked.length - 1] ?? []).map(problem);
  };
  return { asked, check };
}

describe('settle', () => {
  it('takes everything when there is no problem', async () => {
    const { asked, check } = checks([]);
    expect(await settle(['a', 'b'], check)).toEqual({ ready: ['a', 'b'], problems: new Map(), others: [] });
    expect(asked).toEqual([['a', 'b']]);
  });

  it('leaves out what has a problem, also one that only shows without it', async () => {
    const { asked, check } = checks(['b'], ['a'], []);
    const { ready, problems } = await settle(['a', 'b', 'c'], check);
    expect(ready).toEqual(['c']);
    expect([...problems.keys()]).toEqual(['b', 'a']);
    expect(asked).toEqual([['a', 'b', 'c'], ['a', 'c'], ['c']]);
  });

  it('publishes nothing while the change would break an item that was not picked', async () => {
    const { check } = checks(['x']);
    expect(await settle(['a'], check)).toEqual({ ready: [], problems: new Map(), others: [problem('x')] });
  });

  it('asks nothing when nothing is left', async () => {
    const { asked, check } = checks(['a']);
    expect((await settle(['a'], check)).ready).toEqual([]);
    expect(asked).toEqual([['a']]);
  });
});
