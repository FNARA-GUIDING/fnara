import { questionFigures } from './question-figures';

const question = { id: 'q', name: 'How is it?', people: 4 };

describe('figures of a question', () => {
  it('gives the score, the groups and every number from 0', () => {
    const { figure, charts } = questionFigures({ ...question, type: 'nps', score: -25, promoters: 1, passives: 1, detractors: 2, counts: [2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1] });
    expect(figure?.value).toBe('-25');
    expect(charts[0]?.bars.map(({ people }) => people)).toEqual([1, 1, 2]);
    expect(charts[1]?.bars).toHaveLength(11);
    expect(charts[1]?.bars[0]).toEqual({ id: '0', name: '0', people: 2 });
  });

  it('counts a rating from 1, and has no figure without answers', () => {
    expect(questionFigures({ ...question, type: 'rating', average: 4.5, counts: [0, 0, 0, 2, 2] })).toMatchObject({ figure: { value: '4.5', label: 'Average, from 1 to 5' }, charts: [{ bars: [{ name: '1' }, {}, {}, {}, { name: '5' }] }] });
    expect(questionFigures({ ...question, people: 0, type: 'rating', average: null, counts: [0, 0, 0] }).figure).toBeUndefined();
  });

  it('has no chart for texts', () => expect(questionFigures({ ...question, type: 'text' }).charts).toEqual([]));
});
