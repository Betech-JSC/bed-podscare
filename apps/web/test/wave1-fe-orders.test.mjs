import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');

function readWebFile(relPath) {
  return fs.readFileSync(path.join(webRoot, relPath), 'utf-8');
}

describe('Wave 1 FE Orders: Server-Side Pagination, Lazy Detail, Conditional Modals & Options Endpoints', () => {
  test('1. /repairs uses server-side pagination (per_page=15), server summary, lazy getRepairById, showAddServiceForm guard, and conditional modals', () => {
    const repairsCode = readWebFile('app/repairs/page.tsx');
    const queuePaneCode = readWebFile('app/repairs/components/RepairQueuePane.tsx');

    // Server-side pagination without hardcoded all=true
    assert.ok(
      repairsCode.includes('per_page: perPage') &&
        !repairsCode.includes("per_page: 'all'") &&
        !repairsCode.includes('all: true,'),
      '/repairs must send per_page: perPage (default 15) and must not hardcode per_page="all" / all=true'
    );
    assert.ok(
      repairsCode.includes('serverPaginated={true}') &&
        queuePaneCode.includes('if (serverPaginated || perPage === \'all\') return groupedRows;'),
      'RepairQueuePane must bypass client-side slicing when serverPaginated is true'
    );

    // Server summary for tabs & status reconciliation counts
    assert.ok(
      repairsCode.includes('apiOrdersData?.summary') &&
        repairsCode.includes('effectiveSummary?.open_count') &&
        repairsCode.includes('effectiveSummary?.warranty_count'),
      '/repairs must compute statusReconciliationCounts and orderCounts from server summary'
    );

    // Lazy GET /orders/{id}
    assert.ok(
      repairsCode.includes("queryKey: ['order-detail', selectedOrderDetailId]") &&
        repairsCode.includes('repairService.getRepairById(selectedOrderDetailId)'),
      '/repairs must lazy-fetch GET /api/v1/orders/{id} when an order is selected'
    );

    // Guard /services until showAddServiceForm === true
    assert.ok(
      repairsCode.includes('if (!selectedOrderId || !showAddServiceForm) return;'),
      '/repairs must only call serviceService.getServices when showAddServiceForm is true'
    );

    // Conditional mount for modals
    assert.ok(
      repairsCode.includes('{intakeModalOpen && (') &&
        repairsCode.includes('{checkoutModalOpen && selectedOrder && (') &&
        repairsCode.includes('{adminEditModalOpen && selectedOrder && canEditOrderComprehensive && (') &&
        repairsCode.includes('{adminDeleteModalOpen && selectedOrder &&') &&
        repairsCode.includes('{refundModalOpen && selectedOrder && (') &&
        repairsCode.includes('{hydratedTechCompleteOrder && ('),
      '/repairs must conditionally mount all order modals so closed modals do not fire APIs'
    );
  });

  test('2. /tech uses server-side pagination (per_page=15), server tab counts, lazy getRepairById, and conditional modals', () => {
    const techCode = readWebFile('app/tech/page.tsx');

    assert.ok(
      techCode.includes('per_page: perPage') &&
        !techCode.includes("per_page: 'all'") &&
        !techCode.includes('all: true,'),
      '/tech must use server-side pagination (default per_page=15) without hardcoded per_page="all"'
    );
    assert.ok(
      techCode.includes("repairService.getSidebarCounts(") &&
        techCode.includes("params.technician_id = 'unassigned'") &&
        techCode.includes("params.special_parts_status = 'all'"),
      '/tech must use server-side tab filters and repairService.getSidebarCounts for KPI/tab badges'
    );
    assert.ok(
      techCode.includes('repairService.getRepairById(selectedOrderDetailId)') &&
        techCode.includes('repairService.getRepairById(order.id)'),
      '/tech must lazy-fetch GET /orders/{id} when opening detail modal or printing K80 slip'
    );
    assert.ok(
      techCode.includes('{detailModalOpen && activeSelectedOrder && (') &&
        techCode.includes('{handoverModalOpen && (') &&
        techCode.includes('{specialPartsModalOpen && ('),
      '/tech must conditionally mount TechOrderDetailModal, HandoverTechModal, and SpecialPartsRequestModal'
    );
  });

  test('3. /qc uses server-side pagination (per_page=15) for pending & history and lazy getRepairById on inspect', () => {
    const qcCode = readWebFile('app/qc/page.tsx');

    assert.ok(
      qcCode.includes('per_page: pendingPerPage') &&
        qcCode.includes('per_page: historyPerPage') &&
        !qcCode.includes("per_page: 'all'") &&
        !qcCode.includes('per_page: 250'),
      '/qc must use server-side pagination (default 15) for both pending QC and QC history without per_page="all" or 250'
    );
    assert.ok(
      qcCode.includes('repairService\n      .getRepairById(order.id)') ||
        qcCode.includes('repairService.getRepairById(order.id)'),
      '/qc must lazy-fetch GET /orders/{id} when opening inspect modal'
    );
  });

  test('4. /quotes uses server-side pagination (per_page=15), bounded pending quotes, and does not depend on global orders', () => {
    const quotesCode = readWebFile('app/quotes/page.tsx');

    assert.ok(
      quotesCode.includes('per_page: perPage') &&
        !quotesCode.includes("per_page: 'all'") &&
        !quotesCode.includes('all: true'),
      '/quotes must not call per_page="all" or all=true'
    );
    assert.ok(
      quotesCode.includes("status: 'pending', page: 1, per_page: 50") &&
        quotesCode.includes("return 'quote_candidates';"),
      '/quotes must fetch server-paginated quote candidates and bounded pending quotes'
    );
    assert.ok(
      quotesCode.includes('{quoteModalOpen && selectedOrder && (') &&
        quotesCode.includes('{rejectModalOpen && rejectOrder && ('),
      '/quotes must conditionally mount Quote and Reject modals'
    );
  });

  test('5. /payments VietQR dropdown uses statuses=ready_for_return,waiting_pickup&unpaid_only=1&per_page=50 and conditional modals', () => {
    const paymentsCode = readWebFile('app/payments/page.tsx');

    assert.ok(
      paymentsCode.includes("statuses: 'ready_for_return,waiting_pickup'") &&
        paymentsCode.includes('unpaid_only: 1') &&
        paymentsCode.includes('per_page: 50') &&
        !paymentsCode.includes("per_page: 'all'"),
      '/payments VietQR dropdown must use statuses=ready_for_return,waiting_pickup, unpaid_only=1, per_page=50'
    );
    assert.ok(
      paymentsCode.includes('{vietQrModalOpen && activeVietQrPayment && (') &&
        paymentsCode.includes('{refundModalOpen && ('),
      '/payments must conditionally mount VietQrPaymentModal and RefundModal'
    );
  });

  test('6. /timeline and /print/[id] do not depend on global orders list', () => {
    const timelineCode = readWebFile('app/timeline/page.tsx');
    const printCode = readWebFile('app/print/[id]/page.tsx');

    assert.strictEqual(
      timelineCode.includes('usePodsCare'),
      false,
      '/timeline must not pull global orders from usePodsCare'
    );
    assert.ok(
      printCode.includes('repairService.getRepairById(id)') &&
        !printCode.includes('orders.find('),
      '/print/[id] must fetch GET /api/v1/orders/{id} directly without reading global orders list'
    );
  });

  test('7. Order modals use lightweight /users/options & /inventory/parts/options endpoints and guard on isOpen', () => {
    const adminEditCode = readWebFile('app/components/AdminEditOrderModal.tsx');
    const intakeCode = readWebFile('app/components/IntakeWizardModal.tsx');
    const techModalCode = readWebFile('app/components/TechOrderDetailModal.tsx');
    const handoverCode = readWebFile('app/components/HandoverTechModal.tsx');

    assert.ok(
      adminEditCode.includes('if (!isOpen) return;') &&
        adminEditCode.includes("userService\n      .getOptions({ role: 'technician'") &&
        !adminEditCode.includes("userService\n      .getUsers("),
      'AdminEditOrderModal must guard with if (!isOpen) return and call userService.getOptions({ role: "technician" })'
    );
    assert.ok(
      intakeCode.includes("userService.getOptions({ role: 'cskh'") &&
        !intakeCode.includes("per_page: 'all'"),
      'IntakeWizardModal must call userService.getOptions({ role: "cskh" }) without per_page="all"'
    );
    assert.ok(
      techModalCode.includes("userService\n      .getOptions({ role: 'technician'") &&
        techModalCode.includes('inventoryService\n      .getPartsOptions(') &&
        !techModalCode.includes("per_page: 'all'"),
      'TechOrderDetailModal must call userService.getOptions and inventoryService.getPartsOptions'
    );
    assert.ok(
      handoverCode.includes("userService\n      .getOptions({ role: 'technician'") &&
        !handoverCode.includes("per_page: 'all'"),
      'HandoverTechModal must call userService.getOptions({ role: "technician" }) without per_page="all"'
    );
  });
});
