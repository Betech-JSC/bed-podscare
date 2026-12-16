<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Wave 2 Migration B: Dọn các chỉ mục trùng 100% hoặc prefix dư thừa đã xác minh.
     * Lưu kèm định nghĩa cột để down() có thể khôi phục an toàn.
     *
     * @var array<string, array<string, list<string>>>
     */
    protected array $redundantIndexes = [
        'notifications' => [
            'idx_notif_user_read'   => ['user_id', 'is_read'],
            'idx_notif_branch_read' => ['branch_id', 'is_read'],
        ],
        'telegram_recipients' => [
            'idx_tg_connect_token' => ['connect_token'],
        ],
        'tenants' => [
            'tenants_code_index'   => ['code'],
            'tenants_status_index' => ['status'],
        ],
        'saas_invoices' => [
            'saas_invoices_reference_code_index' => ['reference_code'],
        ],
        'sepay_transactions' => [
            'sepay_transactions_sepay_transaction_id_index' => ['sepay_transaction_id'],
        ],
        'payments' => [
            'idx_payments_order'   => ['repair_order_id'],
            'idx_pay_order_status' => ['repair_order_id', 'status'],
            'idx_pay_status'       => ['status'],
        ],
        'repair_orders' => [
            'idx_orders_branch' => ['branch_id'],
            'idx_orders_tech'   => ['technician_id'],
        ],
        'qc_inspections' => [
            'idx_qc_order' => ['repair_order_id'],
        ],
        'inventory_transactions' => [
            'idx_inv_tx_order' => ['repair_order_id'],
        ],
        'goods_receipts' => [
            'idx_goods_receipts_tenant_branch' => ['tenant_id', 'branch_id'],
        ],
        'suppliers' => [
            'idx_suppliers_tenant' => ['tenant_id'],
        ],
        'cash_transactions' => [
            'cash_transactions_tenant_id_index' => ['tenant_id'],
        ],
        'work_shifts' => [
            'work_shifts_tenant_id_index' => ['tenant_id'],
        ],
    ];

    public function up(): void
    {
        foreach ($this->redundantIndexes as $tableName => $tableIndexes) {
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
                    // MySQL error 1553: Cannot drop index needed in a foreign key constraint
                    if (str_contains($e->getMessage(), '1553')) {
                        continue;
                    }

                    throw $e;
                }
            }
        }
    }

    public function down(): void
    {
        foreach ($this->redundantIndexes as $tableName => $tableIndexes) {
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
};
