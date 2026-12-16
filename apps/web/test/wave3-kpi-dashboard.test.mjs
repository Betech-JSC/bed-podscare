import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '../..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf-8');
}

describe('Wave 3 KPI Dashboard, Lazy Breakdown & Excel Export', () => {
  test('1. @podscare/api-client KpiService exposes getOrdersBreakdown with per_page="all" opt-in support', () => {
    const kpiServiceCode = readRepoFile('packages/api-client/src/services/kpi.service.ts');

    assert.ok(
      kpiServiceCode.includes('export interface KpiOrdersBreakdownParams') &&
        kpiServiceCode.includes('export interface KpiOrdersBreakdownSummary') &&
        kpiServiceCode.includes('async getOrdersBreakdown(params?: KpiOrdersBreakdownParams)') &&
        kpiServiceCode.includes("this.http.get('/api/v1/kpi/orders-breakdown'"),
      'KpiService must expose getOrdersBreakdown calling GET /api/v1/kpi/orders-breakdown'
    );
    assert.ok(
      kpiServiceCode.includes("if (params?.per_page === 'all' || params?.all === true)"),
      'KpiService.getOrdersBreakdown must normalize per_page="all" and all=true for opt-in Excel export'
    );
  });

  test('2. DashboardPage reads slim top-level kpiData (no data.summary / embedded breakdowns) and lazy-fetches paginated orders-breakdown', () => {
    const dashboardCode = readRepoFile('apps/web/app/dashboard/page.tsx');

    // Slim payload: no data.summary duplication and no embedded monthly/daily breakdowns
    assert.strictEqual(
      dashboardCode.includes('kpiData?.summary'),
      false,
      'DashboardPage must read top-level kpiData.* directly without depending on removed data.summary'
    );
    assert.strictEqual(
      dashboardCode.includes('monthly_orders_breakdown') ||
        dashboardCode.includes('selected_date_orders_breakdown'),
      false,
      'DashboardPage must not read removed monthly_orders_breakdown or selected_date_orders_breakdown from /kpi/dashboard'
    );

    // Lazy server-paginated breakdown query
    assert.ok(
      dashboardCode.includes("queryKey: [\n      'kpi-orders-breakdown'") &&
        dashboardCode.includes('kpiService.getOrdersBreakdown({') &&
        dashboardCode.includes('enabled: drilldownModalOpen') &&
        dashboardCode.includes('const [drilldownPerPage, setDrilldownPerPage] = useState<number | \'all\'>(15);') &&
        dashboardCode.includes('const debouncedDrilldownSearch = useDebounce(drilldownSearch, 300);'),
      'DashboardPage must lazy-fetch paginated GET /api/v1/kpi/orders-breakdown (default per_page=15, 300ms search debounce) only when drilldownModalOpen is true'
    );

    // Export Excel uses opt-in per_page=all helper
    assert.ok(
      dashboardCode.includes('fetchAndDownloadRevenueExcelReport({'),
      'DashboardPage handleExportRevenueExcel must fetch full breakdown via fetchAndDownloadRevenueExcelReport'
    );
  });

  test('3. RevenueDrilldownModal integrates <PaginationBar /> and server summary counts', () => {
    const modalCode = readRepoFile('apps/web/app/dashboard/components/RevenueDrilldownModal.tsx');

    assert.ok(
      modalCode.includes('PaginationBar') &&
        modalCode.includes('testIdPrefix="drilldown"') &&
        modalCode.includes('itemLabel="đơn hàng"'),
      'RevenueDrilldownModal must render <PaginationBar testIdPrefix="drilldown" itemLabel="đơn hàng" />'
    );
    assert.ok(
      modalCode.includes('isBreakdownLoading') &&
        modalCode.includes('isExportingExcel') &&
        modalCode.includes('periodCompletedCount'),
      'RevenueDrilldownModal must support server loading state, export loading state, and server tab counts'
    );
  });

  test('4. revenueExcelExport.ts fetches /kpi/orders-breakdown?per_page=all on opt-in export', () => {
    const exportCode = readRepoFile('apps/web/app/dashboard/utils/revenueExcelExport.ts');

    assert.ok(
      exportCode.includes('export async function fetchAndDownloadRevenueExcelReport(') &&
        exportCode.includes('kpiService.getOrdersBreakdown({') &&
        exportCode.includes("per_page: 'all'") &&
        exportCode.includes('all: true'),
      'revenueExcelExport.ts must expose fetchAndDownloadRevenueExcelReport using per_page="all" & all=true'
    );
  });

  test('5. P0-1 Hardening: /dashboard uses role-gated per_page=15 queries (never empty usePodsCare().orders) and lazy getRepairById in handleOpenOrderDetail', () => {
    const dashboardCode = readRepoFile('apps/web/app/dashboard/page.tsx');
    const adminViewCode = readRepoFile('apps/web/app/dashboard/components/AdminDashboardView.tsx');
    const cskhViewCode = readRepoFile('apps/web/app/dashboard/components/CskhDashboardView.tsx');

    // Must not depend on global usePodsCare().orders
    assert.strictEqual(
      /const\s*\{[^}]*\borders\b[^}]*\}\s*=\s*usePodsCare\(\)/.test(dashboardCode),
      false,
      'DashboardPage must not destructure empty orders from usePodsCare()'
    );

    // Role-gated lightweight queries
    assert.ok(
      dashboardCode.includes("queryKey: ['dashboard-admin-recent', branchId]") &&
        dashboardCode.includes("queryKey: ['dashboard-admin-unfinished', branchId]") &&
        dashboardCode.includes("queryKey: ['dashboard-cskh-ready', branchId]") &&
        dashboardCode.includes("queryKey: ['dashboard-cskh-open', branchId]") &&
        dashboardCode.includes("queryKey: ['dashboard-tech-active', branchId, currentUserId]") &&
        dashboardCode.includes('enabled: isAdminRole') &&
        dashboardCode.includes('enabled: isCskhRole') &&
        dashboardCode.includes('enabled: isTechRole'),
      'DashboardPage must use role-gated per_page=15 queries for Admin, CSKH, and Tech'
    );

    // Lazy getRepairById fallback in handleOpenOrderDetail
    assert.ok(
      dashboardCode.includes('const lookupId = orderId !== undefined ? orderId : orderCode;') &&
        dashboardCode.includes('const detailRes = await repairService.getRepairById(lookupId);'),
      'handleOpenOrderDetail must lazy-fetch repairService.getRepairById when order is not in local dashboard list'
    );

    // AdminDashboardView & CskhDashboardView use server totals and system-wide workload_by_status
    assert.ok(
      adminViewCode.includes('kpiData?.total_orders') &&
        adminViewCode.includes('unfinishedTechOrdersTotal') &&
        adminViewCode.includes('kpiData?.workload_by_status?.inspecting') &&
        adminViewCode.includes('kpiData?.workload_by_status?.in_repair') &&
        !adminViewCode.includes('kpiData?.period_workload_by_status?.'),
      'AdminDashboardView must display server totals and system-wide kpiData.workload_by_status for the 6 status bars'
    );
    assert.ok(
      cskhViewCode.includes('cskhReadyTotal') &&
        cskhViewCode.includes('cskhPendingTotal') &&
        cskhViewCode.includes('externalHandedOverCount'),
      'CskhDashboardView must accept server totals for ready, pending, and handed-over counts'
    );
  });
});
