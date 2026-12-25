import { effect, signal, untracked, type ResourceRef } from '@angular/core';

/**
 * `reload()` of a resource does nothing while it loads, and what it then answers can be older than the change that asked
 * for it. This one remembers, and loads once more. Call it where `inject` works.
 */
export function reloader(resource: ResourceRef<unknown>) {
  const pending = signal(false);
  effect(() => {
    if (!pending() || resource.isLoading()) return;
    untracked(() => {
      pending.set(false);
      resource.reload();
    });
  });
  return {
    pending: pending.asReadonly(),
    // At once when it can, also after the page is gone.
    reload: () => {
      if (!resource.reload()) pending.set(true);
    },
  };
}
