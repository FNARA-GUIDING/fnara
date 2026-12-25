import { createCore, type Core, type InitOptions } from './core.js';
import { guard } from './guard.js';
import { startStudio } from './studio-link.js';

export type { InitOptions } from './core.js';
export type { IdentifyOptions } from './person.js';

const MAX_EARLY_CALLS = 100;

let core: Core | undefined;
/** The studio runs: there is no core, so calls only wait, and nothing is shown, recorded or sent. */
let inStudio = false;
/** Calls made before `init`, in order. */
const early: (() => void)[] = [];

/** A public call. Waits for `init` when it comes first. */
function call<A extends unknown[]>(run: (core: Core, ...args: A) => void | Promise<void>): (...args: A) => void {
  const guarded = guard((...args: A) => {
    if (core) return run(core, ...args);
    if (early.length < MAX_EARLY_CALLS) early.push(() => guarded(...args));
  });
  return guarded;
}

/** Starts the SDK. Only the first valid call counts. */
export const init = guard((options: InitOptions) => {
  if (core || inStudio || !options?.projectKey || !options.pointerUrl) return;
  const begin = guard(() => {
    core = createCore(options);
    for (const run of early.splice(0)) run();
  });
  inStudio = startStudio(options, () => {
    inStudio = false;
    begin();
  });
  if (!inStudio) begin();
});

/** Says who the person is. Traits are added to the ones already known. */
export const identify = call((core, ...args: Parameters<Core['identify']>) => core.identify(...args));

/** Records something the person did, by name. */
export const track = call((core, name: string) => core.track(name));

/** Shows a flow now, whatever its audience. */
export const start = call((core, flowId: string) => core.start(flowId));

/** Tells the SDK the page changed. Needed only when the address stays the same. */
export const page = call((core) => core.page());

/** Forgets the person and removes every guide from the page. Call it on sign out. */
export const reset = call((core) => core.reset());

/** Injects the studio script at runtime. The SDK never imports the studio statically. */
export const loadStudio = call((core) => core.loadStudio());
