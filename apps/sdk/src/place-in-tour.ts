import { tabStorage } from './storage.js';

/** After this long the person has moved on. */
const MAX_AGE_MS = 30 * 60_000;

interface PlaceInTour {
  flowId: string;
  /** Ids of the steps the person saw, the current one last. */
  steps: string[];
  /** The tour was on the page, so it goes on by itself on the next one. */
  isOpen: boolean;
  at: number;
}

/** Where the person is in a tour, so that it goes on after a page load. One tour at a time, for this tab. */
export function createPlaceInTour(projectKey: string) {
  const key = `fnara:${projectKey}:tour`;
  return {
    read(): PlaceInTour | undefined {
      try {
        const place = JSON.parse(tabStorage.get(key) ?? 'null') as PlaceInTour | null;
        return place && Array.isArray(place.steps) && Date.now() - place.at < MAX_AGE_MS ? place : undefined;
      } catch {
        return undefined; // Not ours. The next write replaces it.
      }
    },
    save(flowId: string, steps: string[], isOpen: boolean): void {
      tabStorage.set(key, JSON.stringify({ flowId, steps, isOpen, at: Date.now() } satisfies PlaceInTour));
    },
    clear(): void {
      tabStorage.remove(key);
    },
  };
}
