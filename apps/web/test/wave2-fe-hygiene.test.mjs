import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');

describe('Wave 2 FE Hygiene: NotificationProvider, ShiftProvider & On-Demand Route-Gated Catalog', () => {
  test('1. NotificationProvider memoizes context value and avoids setIsLoading re-render storm on 15s polling', () => {
    const notifCode = fs.readFileSync(
      path.join(webRoot, 'app/providers/NotificationProvider.tsx'),
      'utf-8'
    );

    assert.ok(
      notifCode.includes('const contextValue = useMemo(') &&
        notifCode.includes('<NotificationContext.Provider value={contextValue}>'),
      'NotificationProvider must memoize NotificationContext.Provider value with useMemo'
    );

    assert.ok(
      notifCode.includes('const hasInitialLoadedRef = useRef<boolean>(false)'),
      'NotificationProvider must track initial load via hasInitialLoadedRef'
    );
    assert.ok(
      notifCode.includes('const shouldToggleLoading = !options?.silent && !hasInitialLoadedRef.current'),
      'NotificationProvider must only toggle isLoading on first non-silent load'
    );
    assert.ok(
      notifCode.includes('void refreshNotifications({ silent: true })'),
      '15s background polling, focus refresh, and socket sync must pass { silent: true }'
    );
  });

  test('2. NotificationProvider stabilizes sessionKey and WebSocket channels/callbacks against /auth/me hydration', () => {
    const notifCode = fs.readFileSync(
      path.join(webRoot, 'app/providers/NotificationProvider.tsx'),
      'utf-8'
    );

    assert.ok(
      notifCode.includes('const channelsKey = rawChannels.join(\'|\')'),
      'useSocketNotifications must stabilize channel array identity via channelsKey'
    );
    assert.ok(
      notifCode.includes('const onOperationalEventRef = useRef(onOperationalEvent)'),
      'useSocketNotifications must hold onOperationalEvent in a ref so callback changes do not reconnect Reverb'
    );
    assert.ok(
      notifCode.includes('}, [enabled, channelsKey, activeChannels]);'),
      'WebSocket useEffect must NOT depend on onOperationalEvent'
    );
    assert.ok(
      notifCode.includes('const normalizedSessionRole = normalizeNotificationRole(explicitRole)'),
      'sessionKey must normalize role/userId/tenantId to prevent redundant teardown after /auth/me'
    );
  });

  test('3. ShiftProvider memoizes context value with useMemo and callbacks with useCallback', () => {
    const shiftCode = fs.readFileSync(
      path.join(webRoot, 'app/providers/ShiftProvider.tsx'),
      'utf-8'
    );

    assert.ok(
      shiftCode.includes('const refreshShift = useCallback(') &&
        shiftCode.includes('const openPrintModal = useCallback(') &&
        shiftCode.includes('const closePrintModal = useCallback('),
      'ShiftProvider callbacks must be wrapped in useCallback'
    );
    assert.ok(
      shiftCode.includes('const value = useMemo(') &&
        shiftCode.includes('<ShiftContext.Provider value={value}>'),
      'ShiftProvider context value must be wrapped in useMemo'
    );
  });

  test('4. providers.tsx moves /branches and /devices* from eager global fetch to route-gated + dedup ensureBranches/ensureDeviceCatalog', () => {
    const providersCode = fs.readFileSync(
      path.join(webRoot, 'app/providers.tsx'),
      'utf-8'
    );

    // Ensure auth mount effect only calls syncCurrentUserFromMe, NOT eager fetchBranches/fetchDeviceProfiles
    const authEffectMatch = providersCode.match(
      /useEffect\(\(\) => \{\s*if \(isAuthenticated && token\) \{\s*syncCurrentUserFromMe\(\);\s*\}\s*\}, \[isAuthenticated, token, syncCurrentUserFromMe\]\);/
    );
    assert.ok(
      authEffectMatch,
      'Auth mount useEffect must only call syncCurrentUserFromMe() without eager fetchBranches()/fetchDeviceProfiles()'
    );

    // Dedup refs & helpers exist
    assert.ok(
      providersCode.includes('branchesLoadedRef') &&
        providersCode.includes('branchesInFlightRef') &&
        providersCode.includes('deviceCatalogLoadedRef') &&
        providersCode.includes('deviceCatalogInFlightRef'),
      'providers.tsx must maintain loaded + in-flight dedup refs for branches and device catalog'
    );
    assert.ok(
      providersCode.includes('const ensureBranches = useCallback(') &&
        providersCode.includes('const ensureDeviceCatalog = useCallback('),
      'providers.tsx must expose ensureBranches and ensureDeviceCatalog callbacks'
    );
    assert.ok(
      providersCode.includes('if (shouldAutoFetchBranches(pathname))') &&
        providersCode.includes('if (shouldAutoFetchDeviceCatalog(pathname))'),
      'providers.tsx must gate automatic catalog fetches by pathname'
    );
  });

  test('5. Route-gate helpers exclude non-catalog routes (/tech, /audit, /payments, /warranty, /partners, /kpi, /subscription, /shifts)', () => {
    const providersCode = fs.readFileSync(
      path.join(webRoot, 'app/providers.tsx'),
      'utf-8'
    );

    const branchesMatch = providersCode.match(/export const BRANCHES_AUTO_ROUTES = \[([^\]]+)\]/);
    const devicesMatch = providersCode.match(/export const DEVICE_CATALOG_AUTO_ROUTES = \[([^\]]+)\]/);
    assert.ok(branchesMatch && devicesMatch, 'Auto-route constants must be exported');

    const branchesRoutes = branchesMatch[1].match(/'[^']+'/g)?.map((s) => s.slice(1, -1)) || [];
    const devicesRoutes = devicesMatch[1].match(/'[^']+'/g)?.map((s) => s.slice(1, -1)) || [];

    const shouldFetch = (routes, p) =>
      routes.some((r) => p === r || p.startsWith(`${r}/`));

    const excludedRoutes = [
      '/tech',
      '/audit',
      '/payments',
      '/warranty',
      '/partners',
      '/kpi',
      '/subscription',
      '/shifts',
    ];
    for (const r of excludedRoutes) {
      assert.strictEqual(
        shouldFetch(branchesRoutes, r),
        false,
        `${r} must NOT auto-fetch /branches`
      );
      assert.strictEqual(
        shouldFetch(devicesRoutes, r),
        false,
        `${r} must NOT auto-fetch /devices*`
      );
    }

    // Positive checks
    assert.strictEqual(shouldFetch(branchesRoutes, '/branches'), true);
    assert.strictEqual(shouldFetch(branchesRoutes, '/users'), true);
    assert.strictEqual(shouldFetch(branchesRoutes, '/repairs'), true);
    assert.strictEqual(shouldFetch(branchesRoutes, '/customers'), true);
    assert.strictEqual(shouldFetch(devicesRoutes, '/devices'), true);
    assert.strictEqual(shouldFetch(devicesRoutes, '/repairs'), true);
    assert.strictEqual(shouldFetch(devicesRoutes, '/customers'), true);
  });
});
