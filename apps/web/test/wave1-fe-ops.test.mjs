import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, '..');

function readWebFile(relPath) {
  return fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
}

test('Wave 1 /inventory: replaces 2x all=true mount queries with /inventory/daily-summary and removes eager mount loads', () => {
  const src = readWebFile('app/inventory/page.tsx');

  assert.match(
    src,
    /\/api\/v1\/inventory\/daily-summary/,
    'inventory/page.tsx must call GET /api/v1/inventory/daily-summary'
  );
  assert.doesNotMatch(
    src,
    /inventory-daily-export-summary/,
    'inventory/page.tsx must not keep old dailyTxData all=true mount query'
  );
  assert.doesNotMatch(
    src,
    /inventory-daily-repairs-parts/,
    'inventory/page.tsx must not keep old dailyRepairsData all=true mount query'
  );
  assert.doesNotMatch(
    src,
    /supplierService\.getSuppliers\(\{\s*per_page:\s*'all'/,
    'inventory/page.tsx must not eagerly call supplierService.getSuppliers(all) on mount'
  );
  assert.doesNotMatch(
    src,
    /inventoryService\.getParts\(\{\s*per_page:\s*'all'/,
    'inventory/page.tsx must not eagerly call inventoryService.getParts(all) on mount'
  );
  // Export Excel handlers remain opt-in on click
  assert.match(src, /const handleExportDailyParts = useCallback/);
  assert.match(src, /const handleExportOrderPartsUsage = useCallback/);
});

test('Wave 1 /inventory modals: lazy-load options endpoints and conditional mount across all 4 tabs', () => {
  const createReceiptSrc = readWebFile('app/inventory/components/CreateGoodsReceiptModal.tsx');
  assert.match(createReceiptSrc, /\/api\/v1\/suppliers\/options/);
  assert.match(createReceiptSrc, /\/api\/v1\/inventory\/parts\/options/);
  assert.match(createReceiptSrc, /if \(!isOpen\) return;/);

  const createTxSrc = readWebFile('app/inventory/components/CreatePartTransactionModal.tsx');
  assert.match(createTxSrc, /\/api\/v1\/inventory\/parts\/options/);
  assert.match(createTxSrc, /if \(!isOpen\) return;/);

  const stockTabSrc = readWebFile('app/inventory/components/StockTab.tsx');
  assert.match(stockTabSrc, /\{transactionModalOpen && \(\s*<CreatePartTransactionModal/);

  const movementsTabSrc = readWebFile('app/inventory/components/MovementsTab.tsx');
  assert.match(movementsTabSrc, /\{transactionModalOpen && \(\s*<CreatePartTransactionModal/);

  const receiptsTabSrc = readWebFile('app/inventory/components/ReceiptsTab.tsx');
  assert.match(receiptsTabSrc, /\{viewDetailModalOpen && selectedReceipt && \(\s*<ViewReceiptDetailModal/);
  assert.match(receiptsTabSrc, /\{createReceiptModalOpen && \(\s*<CreateGoodsReceiptModal/);
  assert.match(receiptsTabSrc, /items_count/);

  const suppliersTabSrc = readWebFile('app/inventory/components/SuppliersTab.tsx');
  assert.match(suppliersTabSrc, /\{createSupplierModalOpen && \(\s*<CreateSupplierModal/);
  assert.match(suppliersTabSrc, /\{repayModalOpen && \(\s*<RepaySupplierDebtModal/);
  assert.match(suppliersTabSrc, /\{historyModalOpen && \(\s*<SupplierDebtHistoryModal/);
  assert.match(suppliersTabSrc, /\{createReceiptModalOpen && \(\s*<CreateGoodsReceiptModal/);
});

test('Wave 1 ViewReceiptDetailModal: lazy-fetches GET /goods-receipts/{id} when opened', () => {
  const src = readWebFile('app/inventory/components/ViewReceiptDetailModal.tsx');
  assert.match(src, /supplierService\s*\.\s*getGoodsReceipt\(/);
  assert.match(src, /items_count/);
  assert.match(src, /data-testid="receipt-detail-loading"/);
});

test('Wave 1 AuditDiffModal + /audit + /platform/stores: uses has_diff and lazy-fetches GET /audit-logs/{id}', () => {
  const modalSrc = readWebFile('app/components/AuditDiffModal.tsx');
  assert.match(modalSrc, /auditService\s*\.\s*getAuditLogById\(/);
  assert.match(modalSrc, /data-testid="audit-diff-detail-loading"/);

  const auditPageSrc = readWebFile('app/audit/page.tsx');
  assert.match(auditPageSrc, /typeof log\.has_diff === 'boolean'/);
  assert.match(auditPageSrc, /\{selectedLogForDiff && \(\s*<AuditDiffModal/);

  const storesPageSrc = readWebFile('app/platform/stores/page.tsx');
  assert.match(storesPageSrc, /typeof \(log as any\)\?\.has_diff === 'boolean'/);
  assert.match(storesPageSrc, /\{selectedLogForDiff && \(\s*<AuditDiffModal/);
});

test('Wave 1 /dashboard: conditionally mounts RevenueDrilldownModal and order modals without changing KPI APIs', () => {
  const src = readWebFile('app/dashboard/page.tsx');
  assert.match(src, /\{drilldownModalOpen && \(\s*<RevenueDrilldownModal/);
  assert.match(src, /\{intakeModalOpen && \(\s*<IntakeWizardModal/);
  assert.match(src, /\{techModalOpen && \(\s*<TechOrderDetailModal/);
});

test('Wave 1 /branding, /devices, /users, /warranty, /shifts, /platform/billing: options endpoint & no duplicate/hidden-tab fetches', () => {
  const brandingSrc = readWebFile('app/branding/page.tsx');
  assert.match(brandingSrc, /\/api\/v1\/users\/options/);
  assert.doesNotMatch(
    brandingSrc,
    /userService\.getUsers\(/,
    'branding/page.tsx must use /api/v1/users/options instead of userService.getUsers(all)'
  );

  const devicesSrc = readWebFile('app/devices/page.tsx');
  assert.match(devicesSrc, /loadData\(false\)/);
  assert.match(devicesSrc, /if \(syncGlobalContext\) \{\s*await fetchDeviceProfiles(?:Ref\.current)?\(\);/);

  const usersSrc = readWebFile('app/users/page.tsx');
  assert.match(usersSrc, /effectiveBranchesRef/);
  assert.match(
    usersSrc,
    /\}, \[searchQuery, roleFilter, statusFilter, page, perPage\]\);/,
    'users/page.tsx fetchUsers must not depend on effectiveBranches'
  );

  const warrantySrc = readWebFile('app/warranty/page.tsx');
  assert.match(warrantySrc, /if \(activeTab !== 'warranties'\) return;/);
  assert.match(warrantySrc, /if \(activeTab !== 'claims'\) return;/);

  const shiftsSrc = readWebFile('app/shifts/page.tsx');
  assert.match(shiftsSrc, /if \(activeTab !== 'cashbook'\) return;/);
  assert.match(shiftsSrc, /if \(activeTab !== 'shifts'\) return;/);

  const billingSrc = readWebFile('app/platform/billing/page.tsx');
  assert.match(billingSrc, /const loadStats = useCallback/);
  assert.match(billingSrc, /const loadTransactions = useCallback/);
});
