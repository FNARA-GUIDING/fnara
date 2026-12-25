import { storage } from './storage.js';

/**
 * Which parts of a guide the person opened, in this browser: product updates they saw, and hotspots. Those can be on different pages, so it lasts over a page
 * load: an opened one does not come back, and the guide is complete once all were opened.
 */
export function createOpened(projectKey: string) {
  const key = `fnara:${projectKey}:opened`;
  /** By flow id. Also for when storage is blocked or full. */
  let memory: Record<string, string[]> = {};
  function read(): Record<string, string[]> {
    try {
      memory = (JSON.parse(storage.get(key) ?? 'null') as typeof memory | null) ?? memory;
    } catch {
      // Not ours. The next write replaces it.
    }
    return memory;
  }
  return {
    of(flowId: string): string[] {
      const ids = read()[flowId];
      return Array.isArray(ids) ? ids : [];
    },
    /** An empty list forgets them. */
    save(flowId: string, ids: string[]): void {
      memory = { ...read(), [flowId]: ids };
      if (!ids.length) delete memory[flowId];
      storage.set(key, JSON.stringify(memory));
    },
    clear(): void {
      memory = {};
      storage.remove(key);
    },
  };
}
