import { describe, expect, it } from 'vitest';
import pointer from '../../fixtures/pointer.json' with { type: 'json' };
import release from '../../fixtures/release.json' with { type: 'json' };
import { flowTypeSchema, releasePointerSchema, releaseSchema } from './index.js';

describe('fixtures', () => {
  it('release passes the schema and has every flow type', () => {
    const parsed = releaseSchema.parse(release);
    expect(new Set(parsed.flows.map((f) => f.type))).toEqual(new Set(flowTypeSchema.options));
  });

  it('pointer passes the schema and names the release', () => {
    expect(releasePointerSchema.parse(pointer).release).toBe(release.number);
  });
});
