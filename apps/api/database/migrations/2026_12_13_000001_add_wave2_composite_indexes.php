<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Wave 2 Migration A: Composite indexes cho các truy vấn trọng yếu (dashboard, list, pagination).
     *
     * @var array<string, array<string, list<string>>>
     */
    protected array $indexes = [
        'repair_orders' => [
            'idx_ro_tenant_branch_id'            => ['tenant_id', 'branch_id', 'id'],
            'idx_ro_tenant_id'                   => ['tenant_id', 'id'],
            'idx_ro_tenant_branch_status_handed' => ['tenant_id', 'branch_id', 'status', 'handed_over_at'],
            'idx_ro_tenant_tech_created'         => ['tenant_id', 'technician_id', 'created_at'],
            'idx_ro_tenant_creator_created'      => ['tenant_id', 'created_by_user_id', 'created_at'],
            'idx_ro_tenant_branch_special_parts' => ['tenant_id', 'branch_id', 'special_parts_status'],
            'idx_ro_tenant_customer_id'          => ['tenant_id', 'customer_id', 'id'],
        ],
        'payments' => [
            'idx_pay_tenant_id'                => ['tenant_id', 'id'],
            'idx_pay_tenant_status_paid_at_v2' => ['tenant_id', 'status', 'paid_at'],
            'idx_pay_tenant_created'           => ['tenant_id', 'created_at'],
        ],
        'notifications' => [
            'idx_notif_tenant_id'             => ['tenant_id', 'id'],
            'idx_notif_tenant_branch_role_id' => ['tenant_id', 'branch_id', 'target_role', 'id'],
        ],
        'audit_logs' => [
            'idx_audit_tenant_id'        => ['tenant_id', 'id'],
            'idx_audit_tenant_action_id' => ['tenant_id', 'action', 'id'],
        ],
        'work_shifts' => [
            'idx_work_shifts_tenant_status_opened' => ['tenant_id', 'status', 'opened_at'],
        ],
        'cash_transactions' => [
            'idx_cash_tx_tenant_branch_id' => ['tenant_id', 'branch_id', 'id'],
        ],
        'inventory_transactions' => [
            'idx_inv_tx_branch_created' => ['branch_id', 'created_at'],
        ],
        'warranties' => [
            'idx_warranties_order_status_end' => ['repair_order_id', 'status', 'end_date'],
        ],
        'warranty_claims' => [
            'idx_wc_warranty_status' => ['warranty_id', 'status'],
        ],
        'customers' => [
            'idx_customers_tenant_id' => ['tenant_id', 'id'],
        ],
        'parts' => [
            'idx_parts_tenant_active_name' => ['tenant_id', 'is_active', 'name'],
        ],
        'quote_items' => [
            'idx_quote_items_quote_part' => ['quote_id', 'part_id'],
        ],
        'repair_quotes' => [
            'idx_rq_tenant_status_id' => ['tenant_id', 'status', 'id'],
        ],
        'shipments' => [
            'idx_shipments_tenant_status_id' => ['tenant_id', 'status', 'id'],
        ],
        'sepay_transactions' => [
            'idx_sepay_created_at' => ['created_at'],
        ],
        'saas_invoices' => [
            'idx_saas_inv_status_id' => ['status', 'id'],
        ],
    ];

    public function up(): void
    {
        foreach ($this->indexes as $tableName => $tableIndexes) {
            if (! Schema::hasTable($tableName)) {
                continue;
            }

            foreach ($tableIndexes as $indexName => $columns) {
                if (! Schema::hasColumns($tableName, $columns)) {
                    continue;
                }

                if (Schema::hasIndex($tableName, $indexName)) {
                    continue;
                }

                Schema::table($tableName, function (Blueprint $table) use ($columns, $indexName) {
                    $table->index($columns, $indexName);
                });
            }
        }
    }

    public function down(): void
    {
        foreach ($this->indexes as $tableName => $tableIndexes) {
            if (! Schema::hasTable($tableName)) {
                continue;
            }

            foreach ($tableIndexes as $indexName => $columns) {
                if (! Schema::hasIndex($tableName, $indexName)) {
                    continue;
                }

                try {
                    Schema::table($tableName, function (Blueprint $table) use ($indexName) {
                        $table->dropIndex($indexName);
                    });
                } catch (\Illuminate\Database\QueryException $e) {
                    if (str_contains($e->getMessage(), '1553')) {
                        continue;
                    }

                    throw $e;
                }
            }
        }
    }
};
