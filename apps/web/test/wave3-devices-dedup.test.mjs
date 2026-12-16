import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchDevicesDedup,
  fetchCategoriesDedup,
  invalidateDeviceCatalogDedup,
} from '../app/devices/deviceCatalogDedup.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, '..');

function readWebFile(relPath) {
  return fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
}

test('Wave 3 /devices dedup: concurrent F5 calls (providers + devices page + StrictMode) hit network exactly 1x', async () => {
  invalidateDeviceCatalogDedup();
  let devicesCalls = 0;
  let categoriesCalls = 0;

  const mockGetDevices = async () => {
    devicesCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { data: [{ id: 1, name: 'AirPods Pro 2', category: 'AirPods' }] };
  };

  const mockGetCategories = async () => {
    categoriesCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { data: ['AirPods', 'Apple Watch'] };
  };

  const [d1, d2, d3] = await Promise.all([
    fetchDevicesDedup(mockGetDevices),
    fetchDevicesDedup(mockGetDevices),
    fetchDevicesDedup(mockGetDevices),
  ]);

  const [c1, c2, c3] = await Promise.all([
    fetchCategoriesDedup(mockGetCategories),
    fetchCategoriesDedup(mockGetCategories),
    fetchCategoriesDedup(mockGetCategories),
  ]);

  assert.strictEqual(devicesCalls, 1, 'GET /devices must only be invoked 1x for concurrent callers');
  assert.strictEqual(categoriesCalls, 1, 'GET /devices/categories must only be invoked 1x for concurrent callers');
  assert.deepStrictEqual(d1, d2);
  assert.deepStrictEqual(d2, d3);
  assert.deepStrictEqual(c1, c2);
  assert.deepStrictEqual(c2, c3);

  // Back-to-back call within TTL (e.g. page effect after providers resolves) still reuses fresh result
  const d4 = await fetchDevicesDedup(mockGetDevices);
  const c4 = await fetchCategoriesDedup(mockGetCategories);
  assert.strictEqual(devicesCalls, 1, 'Sequential /devices call within TTL must reuse cached result');
  assert.strictEqual(categoriesCalls, 1, 'Sequential /devices/categories call within TTL must reuse cached result');
  assert.deepStrictEqual(d4, d1);
  assert.deepStrictEqual(c4, c1);
});

test('Wave 3 /devices dedup: invalidateDeviceCatalogDedup and force=true trigger fresh fetch, and errors are never cached', async () => {
  invalidateDeviceCatalogDedup();
  let calls = 0;

  // 1. Error must NOT be cached
  await assert.rejects(
    () =>
      fetchDevicesDedup(async () => {
        calls += 1;
        throw new Error('temporary 500');
      }),
    /temporary 500/
  );
  assert.strictEqual(calls, 1);

  // Retry succeeds
  const firstOk = await fetchDevicesDedup(async () => {
    calls += 1;
    return { data: [{ id: 10 }] };
  });
  assert.strictEqual(calls, 2);
  assert.deepStrictEqual(firstOk, { data: [{ id: 10 }] });

  // 2. invalidateDeviceCatalogDedup forces new fetch on next call
  invalidateDeviceCatalogDedup();
  const afterInvalidate = await fetchDevicesDedup(async () => {
    calls += 1;
    return { data: [{ id: 11 }] };
  });
  assert.strictEqual(calls, 3);
  assert.deepStrictEqual(afterInvalidate, { data: [{ id: 11 }] });

  // 3. force: true bypasses TTL cache (used after CRUD mutations)
  const forced = await fetchDevicesDedup(
    async () => {
      calls += 1;
      return { data: [{ id: 12 }] };
    },
    { force: true }
  );
  assert.strictEqual(calls, 4);
  assert.deepStrictEqual(forced, { data: [{ id: 12 }] });
});

test('Wave 3 /devices dedup wiring: providers.tsx and devices/page.tsx share dedup helpers and stabilize mount effect', () => {
  const providersSrc = readWebFile('app/providers.tsx');
  const devicesPageSrc = readWebFile('app/devices/page.tsx');

  // Both providers.tsx and devices/page.tsx wrap getDevices/getCategories with shared dedup helpers
  assert.match(providersSrc, /fetchDevicesDedup\(\(\) => deviceService\.getDevices\(\)\)/);
  assert.match(providersSrc, /fetchCategoriesDedup\(\(\) => deviceService\.getCategories\(\)\)/);
  assert.match(providersSrc, /invalidateDeviceCatalogDedup\(\)/);

  assert.match(devicesPageSrc, /fetchDevicesDedup\(\(\) => deviceService\.getDevices\(\)/);
  assert.match(devicesPageSrc, /fetchCategoriesDedup\(\(\) => deviceService\.getCategories\(\)/);
  assert.match(devicesPageSrc, /invalidateDeviceCatalogDedup\(\)/);

  // devices/page.tsx loadData must NOT depend on unstable fetchDeviceProfiles or toast
  assert.match(devicesPageSrc, /fetchDeviceProfilesRef/);
  assert.match(devicesPageSrc, /toastRef/);
  assert.doesNotMatch(
    devicesPageSrc,
    /\}, \[fetchDeviceProfiles, toast\]\);/,
    'devices/page.tsx loadData must have stable [] deps so auth/me hydration does not re-trigger F5 fetch'
  );

  // providers.tsx must guard invalidateDeviceCatalogDedup() on token transitions so initial hydration (null -> token) does NOT wipe in-flight /devices promise
  assert.match(providersSrc, /const prevTokenRef = React\.useRef<string \| null>\(null\);/);
  assert.match(
    providersSrc,
    /if \(prevToken !== null && prevToken !== token\) \{\s*invalidateDeviceCatalogDedup\(\);/
  );
});

test('Wave 3 /devices dedup: simulates F5 initial hydration (null -> token) without wiping in-flight /devices fetch', async () => {
  invalidateDeviceCatalogDedup();
  let devicesCalls = 0;
  let categoriesCalls = 0;

  const mockGetDevices = async () => {
    devicesCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { data: [{ id: 1, name: 'AirPods Pro 2' }] };
  };
  const mockGetCategories = async () => {
    categoriesCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { data: ['AirPods'] };
  };

  // Step 1: /devices page mounts first before token hydrates from localStorage
  const pageDevicesPromise = fetchDevicesDedup(mockGetDevices);
  const pageCategoriesPromise = fetchCategoriesDedup(mockGetCategories);

  // Step 2: providers.tsx hydrates token: null -> jwt (prevToken === null => must NOT invalidate)
  let prevToken = null;
  const hydratedToken = 'jwt-user-1';
  if (prevToken !== null && prevToken !== hydratedToken) {
    invalidateDeviceCatalogDedup();
  }
  prevToken = hydratedToken;

  // Step 3: providers.tsx ensureDeviceCatalog() fires right after hydration
  const providerDevicesPromise = fetchDevicesDedup(mockGetDevices);
  const providerCategoriesPromise = fetchCategoriesDedup(mockGetCategories);

  const [dPage, dProv, cPage, cProv] = await Promise.all([
    pageDevicesPromise,
    providerDevicesPromise,
    pageCategoriesPromise,
    providerCategoriesPromise,
  ]);

  assert.strictEqual(devicesCalls, 1, 'F5 hydration null -> token must keep 1x GET /devices');
  assert.strictEqual(categoriesCalls, 1, 'F5 hydration null -> token must keep 1x GET /devices/categories');
  assert.deepStrictEqual(dPage, dProv);
  assert.deepStrictEqual(cPage, cProv);

  // Step 4: switching account (jwt-user-1 -> jwt-user-2) MUST invalidate cache
  const nextToken = 'jwt-user-2';
  if (prevToken !== null && prevToken !== nextToken) {
    invalidateDeviceCatalogDedup();
  }
  prevToken = nextToken;
  await fetchDevicesDedup(mockGetDevices);
  assert.strictEqual(devicesCalls, 2, 'Account switch tokenA -> tokenB must invalidate and refetch');
});
