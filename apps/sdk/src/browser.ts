/** Entry of the script-tag build. Takes over from the stub in `snippet.html`. */
import { origin } from './files.js';
import { guard } from './guard.js';
import * as sdk from './index.js';
import { studioLink } from './studio-link.js';

type Call = [name: string, args: ArrayLike<unknown>];
/** `studio`: the token of a studio link, which the snippet took out of the address. */
type Stub = { q?: Call[]; studio?: string };

const target = globalThis as { Fnara?: Stub | typeof sdk };

const run = guard(([name, args]: Call) => {
  (sdk as unknown as Record<string, (...args: unknown[]) => void>)[name]?.(...Array.from(args));
});

guard(() => {
  const stub = target.Fnara as Stub | undefined;
  // The script is on the page twice: the first one stays.
  if (stub && !stub.q) return;

  const script = document.currentScript as HTMLScriptElement | null;
  if (script?.src) {
    origin.filesUrl = new URL('.', script.src).href;
    origin.nonce = script.nonce;
  }

  target.Fnara = sdk;
  if (!stub?.q) return;
  // Before the calls of the stub: `init` asks for it.
  studioLink.token = stub.studio ?? studioLink.token;
  const calls = stub.q.splice(0);
  // Host code may have kept a reference to a stub function.
  Object.assign(stub.q, { push: run });
  calls.forEach(run);
})();
