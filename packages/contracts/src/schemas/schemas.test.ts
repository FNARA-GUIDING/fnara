import { describe, expect, it } from 'vitest';
import { flowManifestSchema, telemetryBatchSchema } from './index.js';

describe('schemas', () => {
  it('accepts a valid flow manifest', () => {
    const result = flowManifestSchema.safeParse({
      id: 'f1',
      projectId: 'p1',
      version: 1,
      name: 'Welcome',
      steps: [{ id: 's1', selectors: [{ kind: 'css', value: '#a' }], block: { id: 'b1', type: 'tooltip' } }],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a step without selectors', () => {
    const result = flowManifestSchema.safeParse({
      id: 'f1', projectId: 'p1', version: 1, name: 'x',
      steps: [{ id: 's1', selectors: [], block: { id: 'b1', type: 'modal' } }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown event type', () => {
    const result = telemetryBatchSchema.safeParse({ projectId: 'p', events: [{ type: 'nope', flowId: 'f', at: 1 }] });
    expect(result.success).toBe(false);
  });
});
