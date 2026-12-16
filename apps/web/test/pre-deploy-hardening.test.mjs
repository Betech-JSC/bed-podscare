import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');

function readWebFile(relPath) {
  return fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
}

test('Pre-Deploy P1-1: Customer Detail Modal paginates orders via GET /customers/{id}/orders and checks w.end_date ?? w.expires_at', () => {
  const customerServiceSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'packages/api-client/src/services/customer.service.ts'),
    'utf8'
  );
  assert.match(
    customerServiceSrc,
    /async getCustomerOrders\(id: string \| number, params\?: CustomerOrderHistoryParams\)/
  );
  assert.match(customerServiceSrc, /\/api\/v1\/customers\/\$\{id\}\/orders/);

  const customersPageSrc = readWebFile('app/customers/page.tsx');
  assert.match(
    customersPageSrc,
    /queryKey:\s*\['customerOrders',\s*selectedCustomerId,\s*ordersPage,\s*ordersPerPage\]/,
    'customers/page.tsx must use a dedicated server-paginated customerOrders query'
  );
  assert.match(
    customersPageSrc,
    /customerService\.getCustomerOrders\(selectedCustomerId,/,
    'customers/page.tsx must fetch paginated order history via customerService.getCustomerOrders'
  );
  assert.match(
    customersPageSrc,
    /w\.end_date\s*\?\?\s*w\.expires_at/,
    'customers/page.tsx must check w.end_date ?? w.expires_at for active warranty count'
  );
});

test('Pre-Deploy P1-2: Inventory Excel export handleExportOrderPartsUsage passes include: "full" to repairService.getRepairs', () => {
  const inventorySrc = readWebFile('app/inventory/page.tsx');
  assert.match(
    inventorySrc,
    /repairService\.getRepairs\(\{[\s\S]*?per_page:\s*'all',[\s\S]*?all:\s*true,[\s\S]*?include:\s*'full'/,
    'handleExportOrderPartsUsage must request include: "full" for complete parts/services Excel export'
  );
});

test('Pre-Deploy P0-2: /inventory and /tech call ensureBranches() on mount so branch dropdowns are never empty', () => {
  const inventorySrc = readWebFile('app/inventory/page.tsx');
  assert.match(inventorySrc, /ensureBranches/);
  assert.match(inventorySrc, /useEffect\(\(\) => \{\s*void ensureBranches\(\);\s*\}, \[ensureBranches\]\)/);

  const techSrc = readWebFile('app/tech/page.tsx');
  assert.match(techSrc, /ensureBranches/);
  assert.match(techSrc, /React\.useEffect\(\(\) => \{\s*void ensureBranches\(\);\s*\}, \[ensureBranches\]\)/);
});

test('Pre-Deploy P2-1: /tech and /quotes reset page to 1 on debouncedSearch instead of raw search', () => {
  const techSrc = readWebFile('app/tech/page.tsx');
  assert.match(
    techSrc,
    /React\.useEffect\(\(\) => \{\s*setPage\(1\);\s*\}, \[dateFilter, branchId, debouncedSearch, activeTab\]\);/,
    'tech/page.tsx must depend on debouncedSearch when resetting page to 1'
  );

  const quotesSrc = readWebFile('app/quotes/page.tsx');
  assert.match(
    quotesSrc,
    /useEffect\(\(\) => \{\s*setPage\(1\);\s*\}, \[debouncedSearch, filterStatus\]\);/,
    'quotes/page.tsx must depend on debouncedSearch when resetting page to 1'
  );
});
