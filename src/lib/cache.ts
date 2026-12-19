const CACHE_PREFIX = "tpa_swr_v1:";
const mem = new Map<string, { ts: number; data: unknown }>();

export function getCached<T>(key: string, maxAgeMs = 5 * 60_000): T | null {
  const inMem = mem.get(key);
  if (inMem && Date.now() - inMem.ts < maxAgeMs) {
    return inMem.data as T;
  }
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; data: T };
    if (Date.now() - parsed.ts < maxAgeMs) {
      mem.set(key, parsed);
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setCached<T>(key: string, data: T): void {
  const entry = { ts: Date.now(), data };
  mem.set(key, entry);
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // quota exceeded or disabled
  }
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    mem.clear();
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
    return;
  }
  for (const k of mem.keys()) {
    if (k.startsWith(prefix)) mem.delete(k);
  }
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX + prefix)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export async function swrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: { maxAgeMs?: number; force?: boolean }
): Promise<T> {
  if (!options?.force) {
    const hit = getCached<T>(key, options?.maxAgeMs ?? 120_000);
    if (hit !== null) return hit;
  }
  const fresh = await fetcher();
  setCached(key, fresh);
  return fresh;
}
