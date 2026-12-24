/** Web storage that never throws. Private windows, blocked storage and a full quota count as empty. */
function safeStorage(area: () => Storage) {
  return {
    get(key: string): string | null {
      try {
        return area().getItem(key);
      } catch {
        return null;
      }
    },
    /** Returns false when nothing was stored. An older value may still be there: callers keep their own copy in memory. */
    set(key: string, value: string): boolean {
      try {
        area().setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    /** Every key that starts like this. */
    keys(prefix: string): string[] {
      try {
        const store = area();
        const all = Array.from({ length: store.length }, (_, i) => store.key(i));
        return all.filter((key): key is string => !!key?.startsWith(prefix));
      } catch {
        return [];
      }
    },
    remove(key: string): void {
      try {
        area().removeItem(key);
      } catch {
        // Nothing was stored.
      }
    },
  };
}

/** Shared by the tabs of a browser. */
export const storage = safeStorage(() => localStorage);
/** For this tab only, also over a page load. */
export const tabStorage = safeStorage(() => sessionStorage);
