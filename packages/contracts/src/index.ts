/** Types only. This entry point must stay free of runtime code and dependencies. */
export type * from './api.js';

/** A ranked list of ways to find an element. Earlier selectors win. */
export type SelectorKind = 'css' | 'text' | 'testid' | 'role';

export interface Selector {
  kind: SelectorKind;
  value: string;
}

export type BlockType = 'tooltip' | 'modal' | 'banner' | 'hotspot';

export interface Block {
  id: string;
  type: BlockType;
  title?: string;
  body?: string;
}

export interface Step {
  id: string;
  /** Ranked fallback selectors, best first. */
  selectors: Selector[];
  block: Block;
}

export interface FlowManifest {
  id: string;
  projectId: string;
  version: number;
  name: string;
  steps: Step[];
}

export type TelemetryEventType = 'flow_started' | 'step_viewed' | 'step_completed' | 'flow_dismissed';

export interface TelemetryEvent {
  type: TelemetryEventType;
  flowId: string;
  stepId?: string;
  /** Unix epoch milliseconds. */
  at: number;
}

export interface TelemetryBatch {
  projectId: string;
  events: TelemetryEvent[];
}
