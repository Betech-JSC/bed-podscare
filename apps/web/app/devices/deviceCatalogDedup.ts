export const DEFAULT_DEVICE_CATALOG_DEDUP_TTL_MS = 3000;

interface DedupEntry<T> {
  promise: Promise<T> | null;
  value: T | null;
  hasValue: boolean;
  expiresAt: number;
}

export interface DedupFetchOptions {
  force?: boolean;
  ttlMs?: number;
}

function createEmptyEntry<T>(): DedupEntry<T> {
  return {
    promise: null,
    value: null,
    hasValue: false,
    expiresAt: 0,
  };
}

let devicesEntry: DedupEntry<any> = createEmptyEntry();
let categoriesEntry: DedupEntry<any> = createEmptyEntry();

function runDeduped<T>(
  entry: DedupEntry<T>,
  fetcher: () => Promise<T>,
  options?: DedupFetchOptions
): Promise<T> {
  const force = Boolean(options?.force);
  const ttlMs = options?.ttlMs ?? DEFAULT_DEVICE_CATALOG_DEDUP_TTL_MS;
  const now = Date.now();

  if (!force) {
    if (entry.promise) {
      return entry.promise;
    }
    if (entry.hasValue && now < entry.expiresAt) {
      return Promise.resolve(entry.value as T);
    }
  }

  const pending = Promise.resolve()
    .then(() => fetcher())
    .then((result) => {
      entry.value = result;
      entry.hasValue = true;
      entry.expiresAt = Date.now() + ttlMs;
      entry.promise = null;
      return result;
    })
    .catch((err) => {
      // Never cache failed responses so callers can retry cleanly
      entry.promise = null;
      entry.value = null;
      entry.hasValue = false;
      entry.expiresAt = 0;
      throw err;
    });

  entry.promise = pending;
  return pending;
}

/**
 * Deduplicates concurrent and back-to-back GET /api/v1/devices calls
 * shared between PodsCareProviders (ensureDeviceCatalog) and /devices page mount.
 */
export function fetchDevicesDedup<T = any>(
  fetcher: () => Promise<T>,
  options?: DedupFetchOptions
): Promise<T> {
  return runDeduped(devicesEntry as DedupEntry<T>, fetcher, options);
}

/**
 * Deduplicates concurrent and back-to-back GET /api/v1/devices/categories calls
 * shared between PodsCareProviders (ensureDeviceCatalog) and /devices page mount.
 */
export function fetchCategoriesDedup<T = any>(
  fetcher: () => Promise<T>,
  options?: DedupFetchOptions
): Promise<T> {
  return runDeduped(categoriesEntry as DedupEntry<T>, fetcher, options);
}

/**
 * Clears cached/in-flight device catalog entries on CRUD mutations or auth session reset.
 */
export function invalidateDeviceCatalogDedup(): void {
  devicesEntry = createEmptyEntry();
  categoriesEntry = createEmptyEntry();
}
