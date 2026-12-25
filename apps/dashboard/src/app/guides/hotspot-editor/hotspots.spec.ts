import type { Hotspot } from '@fnara/contracts';
import { hotspotSchema } from '@fnara/contracts/schemas';
import { copyHotspot, hotspotName, hotspotProblem, newHotspot } from './hotspots';

const element = { selectors: [{ kind: 'css' as const, value: '#calendar' }], grade: 'fragile' as const };
const done: Hotspot = { ...newHotspot(), element, blocks: [{ type: 'text', id: 't', text: 'Drag to move' }] };

it('says what is missing, exactly when it could not be published', () => {
  expect(hotspotProblem(newHotspot())).toBe('No element yet');
  expect(hotspotProblem({ ...newHotspot(), element })).toBe('Content not finished');
  expect(hotspotProblem({ ...done, blocks: [] })).toBe('Content not finished');
  expect(hotspotProblem(done)).toBeUndefined();
  expect(hotspotSchema.safeParse(done).success).toBe(true);
});

it('has the name of its title or text, and a copy has new ids', () => {
  expect(hotspotName(newHotspot())).toBe('No text yet');
  expect(hotspotName(done)).toBe('Drag to move');
  const copy = copyHotspot(done);
  expect(copy).toEqual({ ...done, id: copy.id, blocks: [{ ...done.blocks[0], id: copy.blocks[0]!.id }] });
  expect(copy.id).not.toBe(done.id);
  expect(copy.blocks[0]!.id).not.toBe('t');
});
