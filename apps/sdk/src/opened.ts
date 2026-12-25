import { storage } from './storage.js';

/**
 * Which parts of a guide the person opened, in this browser: product updates they saw, and hotspots. Those can be on different pages, so it lasts over a page
 * load: an opened one does not come back, and the guide is complete once all were opened.
 */
export function createOpened(projectKey: string) {
  const key = `fnara:${projectKey}:opened`;
  /**
   * Tabs rewrite `key` as a whole, so one can write over what another has just written. Each opened spot also has a key
   * of its own.
   */
  const spotKey = (flowId: string, id: string) => `${key}:${flowId}:${id}`;
  const removeSpots = (prefix: string) => storage.keys(prefix).forEach((name) => storage.remove(name));
  /** By flow id. Also for when storage is blocked or full. */
  let memory: Record<string, string[]> = {};
  function read(): Record<string, string[]> {
    try {
      memory = (JSON.parse(storage.get(key) ?? 'null') as typeof memory | null) ?? memory;
    } catch {
      // Not ours. The next write replaces it.
    }
    for (const name of storage.keys(`${key}:`)) {
      const [flowId, id] = name.slice(key.length + 1).split(':') as [string, string];
      const ids = Array.isArray(memory[flowId]) ? memory[flowId] : [];
      if (!ids.includes(id)) memory[flowId] = [...ids, id];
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
      if (!ids.length) {
        delete memory[flowId];
        removeSpots(spotKey(flowId, ''));
      }
      storage.set(key, JSON.stringify(memory));
      for (const id of ids) storage.set(spotKey(flowId, id), '1');
    },
    clear(): void {
      memory = {};
      storage.remove(key);
      removeSpots(`${key}:`);
    },
  };
}
