import type { FlowManifest } from '@fnara/contracts';
import { OVERLAY_ROOT_ID, ensureShadowRoot } from '@fnara/ui-primitives';

export interface InitOptions {
  projectId: string;
  apiUrl: string;
  /** Where to load the studio script from. Loaded lazily, never bundled. */
  studioUrl?: string;
}

export interface Identity {
  userId: string;
  traits?: Record<string, string>;
}

let options: InitOptions | undefined;
let identity: Identity | undefined;

export function init(opts: InitOptions): void {
  options = opts;
  ensureShadowRoot(OVERLAY_ROOT_ID);
}

export function identify(next: Identity): void {
  identity = next;
}

/** Injects the studio script at runtime. The SDK never imports the studio statically. */
export function loadStudio(): void {
  const url = options?.studioUrl;
  if (!url) return;
  const script = document.createElement('script');
  script.src = url;
  script.async = true;
  document.head.appendChild(script);
}

export function getState(): { options: InitOptions | undefined; identity: Identity | undefined; flows: FlowManifest[] } {
  return { options, identity, flows: [] };
}
