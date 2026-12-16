import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '../..');

describe('Wave 1 FE Shell: Public Route Guard, Over-Fetch Elimination, Role-Scoped Shift, Conditional Modals, PaginationBar & HttpClient', () => {
  test('1. providers.tsx guards public routes and does NOT mount PodsCareProvidersCore/NotificationProvider/ShiftProvider on public routes', () => {
    const providersCode = fs.readFileSync(path.join(webRoot, 'app/providers.tsx'), 'utf-8');

    const expectedPublicRoutes = [
      "'/'",
      "'/login'",
      "'/register'",
      "'/privacy'",
      "'/terms'",
      "'/sla'",
      "'/billing-policy'",
      "'/changelog'",
    ];
    for (const route of expectedPublicRoutes) {
      assert.ok(
        providersCode.includes(route),
        `providers.tsx must list public route ${route} in PUBLIC_EXACT_ROUTES`
      );
    }
    assert.ok(
      providersCode.includes("pathname.startsWith('/track')"),
      'providers.tsx must guard /track* public routes'
    );
    assert.ok(
      providersCode.includes('if (isPublicAppRoute(pathname))') &&
        providersCode.includes('<PublicRouteProviders>{children}</PublicRouteProviders>'),
      'Providers must render lightweight PublicRouteProviders on public routes instead of PodsCareProvidersCore'
    );

    // Ensure PublicRouteProviders does NOT mount NotificationProvider or ShiftProvider
    const publicProviderIdx = providersCode.indexOf('const PublicRouteProviders');
    const providersExportIdx = providersCode.indexOf('export const Providers');
    assert.ok(publicProviderIdx > 0 && providersExportIdx > publicProviderIdx);
    const publicProviderBlock = providersCode.slice(publicProviderIdx, providersExportIdx);
    assert.strictEqual(
      publicProviderBlock.includes('<NotificationProvider'),
      false,
      'PublicRouteProviders must NOT mount NotificationProvider'
    );
    assert.strictEqual(
      publicProviderBlock.includes('<ShiftProvider'),
      false,
      'PublicRouteProviders must NOT mount ShiftProvider'
    );
    assert.strictEqual(
      publicProviderBlock.includes('syncCurrentUserFromMe'),
      false,
      'PublicRouteProviders must NOT fire /auth/me on mount'
    );
  });

  test('2. providers.tsx removes pathname from fetchBranches/fetchDeviceProfiles deps, removes global /tenant/settings, and narrows shouldAutoFetchOrders', () => {
    const providersCode = fs.readFileSync(path.join(webRoot, 'app/providers.tsx'), 'utf-8');

    // No global tenantService.getSettings() call in providers.tsx
    assert.strictEqual(
      providersCode.includes('tenantService.getSettings'),
      false,
      'providers.tsx must NOT call global /tenant/settings (read tenant branding from /auth/me instead)'
    );

    // fetchBranches & fetchDeviceProfiles must NOT depend on pathname
    const fetchBranchesMatch = providersCode.match(
      /const fetchBranches = useCallback\([\s\S]*?\}, \[([^\]]*)\]\);/
    );
    assert.ok(fetchBranchesMatch, 'fetchBranches useCallback must exist');
    assert.strictEqual(
      fetchBranchesMatch[1].includes('pathname'),
      false,
      'fetchBranches deps must NOT include pathname'
    );

    const fetchDevicesMatch = providersCode.match(
      /const fetchDeviceProfiles = useCallback\([\s\S]*?\}, \[([^\]]*)\]\);/
    );
    assert.ok(fetchDevicesMatch, 'fetchDeviceProfiles useCallback must exist');
    assert.strictEqual(
      fetchDevicesMatch[1].includes('pathname'),
      false,
      'fetchDeviceProfiles deps must NOT include pathname'
    );

    // shouldAutoFetchOrders must NOT match /dashboard, /dashboard/cashbook, /timeline, /print/
    const shouldAutoMatch = providersCode.match(
      /const shouldAutoFetchOrders = useCallback\([\s\S]*?\}, \[\]\);/
    );
    assert.ok(shouldAutoMatch, 'shouldAutoFetchOrders must exist');
    const shouldAutoBody = shouldAutoMatch[0];
    assert.strictEqual(shouldAutoBody.includes('/dashboard'), false, 'shouldAutoFetchOrders must exclude /dashboard');
    assert.strictEqual(shouldAutoBody.includes('/timeline'), false, 'shouldAutoFetchOrders must exclude /timeline');
    assert.strictEqual(shouldAutoBody.includes('/print/'), false, 'shouldAutoFetchOrders must exclude /print/*');

    // Context value memoized
    assert.ok(
      providersCode.includes('const contextValue = useMemo<PodsCareContextType>'),
      'PodsCareContext.Provider value must be memoized with useMemo'
    );
  });

  test('3. AppShell.tsx removes /saas/current, uses /orders/sidebar-counts, scopes ShiftControlWidget to admin/cskh, and conditionally mounts modals', () => {
    const appShellCode = fs.readFileSync(
      path.join(webRoot, 'app/components/AppShell.tsx'),
      'utf-8'
    );

    // No global saasService.getCurrent() call
    assert.strictEqual(
      appShellCode.includes('saasService.getCurrent'),
      false,
      'AppShell must NOT call /saas/current globally; derive plan badge from /auth/me currentUser.tenant'
    );
    assert.ok(
      appShellCode.includes('currentUser?.tenant') && appShellCode.includes('?? 365'),
      'AppShell must read tenant plan/days_remaining from currentUser?.tenant with 365 fallback'
    );

    // Sidebar badges via GET /orders/sidebar-counts
    assert.ok(
      appShellCode.includes('repairService.getSidebarCounts') &&
        appShellCode.includes("'orders-sidebar-counts'"),
      'AppShell must fetch sidebar badge counts via repairService.getSidebarCounts'
    );

    // ShiftControlWidget only for admin & cskh
    assert.ok(
      appShellCode.includes("currentUser?.role === 'admin' || currentUser?.role === 'cskh'"),
      'AppShell must render ShiftControlWidget only for admin and cskh'
    );

    // Conditional mount for modals
    assert.ok(
      appShellCode.includes('{logoutModalOpen && ('),
      'AppShell must conditionally mount LogoutConfirmModal'
    );
    assert.ok(
      appShellCode.includes("currentUser?.role !== 'super_admin' && helpModalOpen && ("),
      'AppShell must conditionally mount HelpCenterModal'
    );
    assert.ok(
      appShellCode.includes("currentUser?.role !== 'super_admin' && onboardingModalOpen && ("),
      'AppShell must conditionally mount OnboardingTourModal'
    );
  });

  test('4. ShiftProvider & ShiftControlWidget only enable shift APIs/UI for admin & cskh and conditionally mount all 4 shift modals', () => {
    const shiftProviderCode = fs.readFileSync(
      path.join(webRoot, 'app/providers/ShiftProvider.tsx'),
      'utf-8'
    );
    const shiftWidgetCode = fs.readFileSync(
      path.join(webRoot, 'app/components/ShiftControlWidget.tsx'),
      'utf-8'
    );

    assert.ok(
      shiftProviderCode.includes("activeRole === 'admin' || activeRole === 'cskh'"),
      'ShiftProvider must restrict shift & cashbook API calls to admin and cskh roles'
    );
    assert.ok(
      shiftProviderCode.includes('!isAuthenticated || !isShiftEligibleRole || !effectiveBranchId'),
      'ShiftProvider.refreshShift must bail out for non-admin/non-cskh roles'
    );

    assert.ok(
      shiftWidgetCode.includes("currentUser?.role !== 'admin' && currentUser?.role !== 'cskh'"),
      'ShiftControlWidget must return null for non-admin/non-cskh roles'
    );
    assert.ok(shiftWidgetCode.includes('{openShiftModalOpen && ('), 'OpenShiftModal must be conditionally mounted');
    assert.ok(shiftWidgetCode.includes('{closeShiftModalOpen && ('), 'CloseShiftModal must be conditionally mounted');
    assert.ok(shiftWidgetCode.includes('{createExpenseModalOpen && ('), 'CreateExpenseModal must be conditionally mounted');
    assert.ok(shiftWidgetCode.includes('{printModalOpen && ('), 'ShiftReceiptPrintModal must be conditionally mounted');
  });

  test('5. NotificationProvider memoizes NotificationContext.Provider value', () => {
    const notifCode = fs.readFileSync(
      path.join(webRoot, 'app/providers/NotificationProvider.tsx'),
      'utf-8'
    );
    assert.ok(
      notifCode.includes('const contextValue = useMemo(') &&
        notifCode.includes('<NotificationContext.Provider value={contextValue}>'),
      'NotificationProvider must memoize its context value with useMemo'
    );
  });

  test('6. PaginationBar defaults to [15, 30, 50, 100] without "all" and supports opt-in allowAll prop', () => {
    const paginationCode = fs.readFileSync(
      path.join(repoRoot, 'packages/ui/src/molecules/PaginationBar.tsx'),
      'utf-8'
    );
    assert.ok(
      paginationCode.includes('const DEFAULT_PER_PAGE_OPTIONS: Array<number | \'all\'> = [15, 30, 50, 100];'),
      'DEFAULT_PER_PAGE_OPTIONS must be [15, 30, 50, 100] without "all"'
    );
    assert.ok(
      paginationCode.includes('allowAll?: boolean;') && paginationCode.includes('allowAll = false,'),
      'PaginationBar must expose opt-in allowAll prop defaulting to false'
    );
    assert.ok(
      paginationCode.includes("if ((allowAll || perPage === 'all') && !base.includes('all'))"),
      'PaginationBar must append "all" only when allowAll is true (or controlled perPage is already "all")'
    );
  });

  test('7. HttpClient reads error response body ONCE (text -> JSON.parse) without losing HTTP status on non-JSON error body', async () => {
    const { HttpClient, ApiClientError } = await import(
      path.join(repoRoot, 'packages/api-client/src/http-client.ts')
    );

    const originalFetch = globalThis.fetch;
    try {
      // Case A: Non-JSON HTML 502 error body (body stream can only be read once!)
      let textCalls = 0;
      globalThis.fetch = async () =>
        ({
          ok: false,
          status: 502,
          text: async () => {
            textCalls += 1;
            if (textCalls > 1) throw new TypeError('Body is unusable: Body has already been read');
            return '<html>502 Bad Gateway</html>';
          },
          json: async () => {
            throw new Error('json() should not be called directly on error response');
          },
        });

      const client = new HttpClient('http://localhost:8000');
      await assert.rejects(
        () => client.get('/api/v1/test-html-error'),
        (err) => {
          assert.ok(err instanceof ApiClientError);
          assert.strictEqual(err.status, 502);
          assert.strictEqual(err.data, '<html>502 Bad Gateway</html>');
          return true;
        }
      );
      assert.strictEqual(textCalls, 1, 'Error body must be read exactly once');

      // Case B: Valid JSON 422 error body
      globalThis.fetch = async () =>
        ({
          ok: false,
          status: 422,
          text: async () => JSON.stringify({ success: false, message: 'Validation failed' }),
        });

      await assert.rejects(
        () => client.get('/api/v1/test-json-error'),
        (err) => {
          assert.ok(err instanceof ApiClientError);
          assert.strictEqual(err.status, 422);
          assert.deepStrictEqual(err.data, { success: false, message: 'Validation failed' });
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('8. api-client exposes Wave 1 options, daily-summary, and sidebar-counts helpers', () => {
    const repairSvc = fs.readFileSync(
      path.join(repoRoot, 'packages/api-client/src/services/repair.service.ts'),
      'utf-8'
    );
    const userSvc = fs.readFileSync(
      path.join(repoRoot, 'packages/api-client/src/services/user.service.ts'),
      'utf-8'
    );
    const invSvc = fs.readFileSync(
      path.join(repoRoot, 'packages/api-client/src/services/inventory.service.ts'),
      'utf-8'
    );
    const supSvc = fs.readFileSync(
      path.join(repoRoot, 'packages/api-client/src/services/supplier.service.ts'),
      'utf-8'
    );

    assert.ok(repairSvc.includes('/api/v1/orders/sidebar-counts'), 'repairService must expose getSidebarCounts');
    assert.ok(userSvc.includes('/api/v1/users/options'), 'userService must expose getOptions');
    assert.ok(invSvc.includes('/api/v1/inventory/parts/options'), 'inventoryService must expose getPartsOptions');
    assert.ok(invSvc.includes('/api/v1/inventory/daily-summary'), 'inventoryService must expose getDailySummary');
    assert.ok(supSvc.includes('/api/v1/suppliers/options'), 'supplierService must expose getOptions');
  });
});
