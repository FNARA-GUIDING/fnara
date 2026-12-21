import { z } from 'zod';
import type { Block, FlowManifest, Selector, Step, TelemetryBatch, TelemetryEvent } from '../index.js';

export const selectorSchema = z.object({
  kind: z.enum(['css', 'text', 'testid', 'role']),
  value: z.string().min(1),
});

export const blockSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['tooltip', 'modal', 'banner', 'hotspot']),
  title: z.string().optional(),
  body: z.string().optional(),
});

export const stepSchema = z.object({
  id: z.string().min(1),
  selectors: z.array(selectorSchema).min(1),
  block: blockSchema,
});

export const flowManifestSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  version: z.number().int().nonnegative(),
  name: z.string().min(1),
  steps: z.array(stepSchema),
});

export const telemetryEventSchema = z.object({
  type: z.enum(['flow_started', 'step_viewed', 'step_completed', 'flow_dismissed']),
  flowId: z.string().min(1),
  stepId: z.string().optional(),
  at: z.number().int().nonnegative(),
});

export const telemetryBatchSchema = z.object({
  projectId: z.string().min(1),
  events: z.array(telemetryEventSchema),
});

/**
 * Compile-time check that schemas and types agree in both directions.
 * A mismatch makes `tsc` fail.
 */
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type _SchemaTypeChecks = [
  Assert<Equal<z.infer<typeof selectorSchema>, Selector>>,
  Assert<Equal<z.infer<typeof blockSchema>, Block>>,
  Assert<Equal<z.infer<typeof stepSchema>, Step>>,
  Assert<Equal<z.infer<typeof flowManifestSchema>, FlowManifest>>,
  Assert<Equal<z.infer<typeof telemetryEventSchema>, TelemetryEvent>>,
  Assert<Equal<z.infer<typeof telemetryBatchSchema>, TelemetryBatch>>,
];
