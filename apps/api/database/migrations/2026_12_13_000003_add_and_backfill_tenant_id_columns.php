<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const CHUNK_SIZE = 5000;

    /**
     * Wave 2 Migration C (Pre-Deploy Hardened):
     * 1. Thêm cột nullable tenant_id cho warranties và inventory_transactions (chưa tạo secondary index).
     * 2. Backfill tenant_id theo chunk 5.000 dòng/lượt theo khoảng id để tránh innodb_lock_wait_timeout
     *    trên production (tương thích cả MySQL 8 và SQLite :memory:).
     * 3. Tạo 3 secondary composite indexes SAU KHI backfill hoàn tất để tránh write-amplification.
     */
    public function up(): void
    {
        // Bước 1: Chỉ thêm cột nullable tenant_id trước khi backfill
        if (Schema::hasTable('warranties') && ! Schema::hasColumn('warranties', 'tenant_id')) {
            Schema::table('warranties', function (Blueprint $table) {
                $table->unsignedBigInteger('tenant_id')->nullable()->after('id');
            });
        }

        if (Schema::hasTable('inventory_transactions') && ! Schema::hasColumn('inventory_transactions', 'tenant_id')) {
            Schema::table('inventory_transactions', function (Blueprint $table) {
                $table->unsignedBigInteger('tenant_id')->nullable()->after('id');
            });
        }

        $masterTenantId = Schema::hasTable('tenants')
            ? DB::table('tenants')->where('code', 'fixo-master')->value('id')
            : null;

        // Bước 2: Backfill theo từng chunk 5.000 dòng theo id
        // 2a. warranties.tenant_id từ repair_orders -> customers -> fixo-master
        if (Schema::hasTable('warranties') && Schema::hasColumn('warranties', 'tenant_id')) {
            $this->chunkUpdateNullTenant('warranties', function (int $fromId, int $toId) use ($masterTenantId): void {
                if (Schema::hasTable('repair_orders') && Schema::hasColumn('repair_orders', 'tenant_id')) {
                    DB::statement('
                        UPDATE warranties
                        SET tenant_id = (
                            SELECT repair_orders.tenant_id
                            FROM repair_orders
                            WHERE repair_orders.id = warranties.repair_order_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND repair_order_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if (Schema::hasTable('customers') && Schema::hasColumn('customers', 'tenant_id')) {
                    DB::statement('
                        UPDATE warranties
                        SET tenant_id = (
                            SELECT customers.tenant_id
                            FROM customers
                            WHERE customers.id = warranties.customer_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND customer_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if ($masterTenantId !== null) {
                    DB::table('warranties')
                        ->whereBetween('id', [$fromId, $toId])
                        ->whereNull('tenant_id')
                        ->update(['tenant_id' => (int) $masterTenantId]);
                }
            });
        }

        // 2b. inventory_transactions.tenant_id từ parts -> branches -> repair_orders -> fixo-master
        if (Schema::hasTable('inventory_transactions') && Schema::hasColumn('inventory_transactions', 'tenant_id')) {
            $this->chunkUpdateNullTenant('inventory_transactions', function (int $fromId, int $toId) use ($masterTenantId): void {
                if (Schema::hasTable('parts') && Schema::hasColumn('parts', 'tenant_id')) {
                    DB::statement('
                        UPDATE inventory_transactions
                        SET tenant_id = (
                            SELECT parts.tenant_id
                            FROM parts
                            WHERE parts.id = inventory_transactions.part_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND part_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if (Schema::hasTable('branches') && Schema::hasColumn('branches', 'tenant_id')) {
                    DB::statement('
                        UPDATE inventory_transactions
                        SET tenant_id = (
                            SELECT branches.tenant_id
                            FROM branches
                            WHERE branches.id = inventory_transactions.branch_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND branch_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if (Schema::hasTable('repair_orders') && Schema::hasColumn('repair_orders', 'tenant_id')) {
                    DB::statement('
                        UPDATE inventory_transactions
                        SET tenant_id = (
                            SELECT repair_orders.tenant_id
                            FROM repair_orders
                            WHERE repair_orders.id = inventory_transactions.repair_order_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND repair_order_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if ($masterTenantId !== null) {
                    DB::table('inventory_transactions')
                        ->whereBetween('id', [$fromId, $toId])
                        ->whereNull('tenant_id')
                        ->update(['tenant_id' => (int) $masterTenantId]);
                }
            });
        }

        // 2c. payments.tenant_id IS NULL từ repair_orders -> fixo-master
        if (Schema::hasTable('payments') && Schema::hasColumn('payments', 'tenant_id')) {
            $this->chunkUpdateNullTenant('payments', function (int $fromId, int $toId) use ($masterTenantId): void {
                if (Schema::hasTable('repair_orders') && Schema::hasColumn('repair_orders', 'tenant_id')) {
                    DB::statement('
                        UPDATE payments
                        SET tenant_id = (
                            SELECT repair_orders.tenant_id
                            FROM repair_orders
                            WHERE repair_orders.id = payments.repair_order_id
                            LIMIT 1
                        )
                        WHERE id BETWEEN ? AND ? AND tenant_id IS NULL AND repair_order_id IS NOT NULL
                    ', [$fromId, $toId]);
                }

                if ($masterTenantId !== null) {
                    DB::table('payments')
                        ->whereBetween('id', [$fromId, $toId])
                        ->whereNull('tenant_id')
                        ->update(['tenant_id' => (int) $masterTenantId]);
                }
            });
        }

        // Bước 3: Tạo 3 secondary composite indexes SAU KHI backfill hoàn tất
        if (Schema::hasTable('warranties')) {
            if (! Schema::hasIndex('warranties', 'idx_warranties_tenant_status_end') && Schema::hasColumns('warranties', ['tenant_id', 'status', 'end_date'])) {
                Schema::table('warranties', function (Blueprint $table) {
                    $table->index(['tenant_id', 'status', 'end_date'], 'idx_warranties_tenant_status_end');
                });
            }

            if (! Schema::hasIndex('warranties', 'idx_warranties_tenant_id') && Schema::hasColumns('warranties', ['tenant_id', 'id'])) {
                Schema::table('warranties', function (Blueprint $table) {
                    $table->index(['tenant_id', 'id'], 'idx_warranties_tenant_id');
                });
            }
        }

        if (Schema::hasTable('inventory_transactions')) {
            if (! Schema::hasIndex('inventory_transactions', 'idx_inv_tx_tenant_branch_id') && Schema::hasColumns('inventory_transactions', ['tenant_id', 'branch_id', 'id'])) {
                Schema::table('inventory_transactions', function (Blueprint $table) {
                    $table->index(['tenant_id', 'branch_id', 'id'], 'idx_inv_tx_tenant_branch_id');
                });
            }
        }
    }

    /**
     * Chia khoảng [min_id .. max_id] của các bản ghi tenant_id IS NULL thành từng lát CHUNK_SIZE dòng.
     *
     * @param  callable(int, int): void  $callback
     */
    private function chunkUpdateNullTenant(string $table, callable $callback): void
    {
        $bounds = DB::table($table)
            ->whereNull('tenant_id')
            ->selectRaw('MIN(id) as min_id, MAX(id) as max_id')
            ->first();

        if (! $bounds || $bounds->min_id === null || $bounds->max_id === null) {
            return;
        }

        $minId = (int) $bounds->min_id;
        $maxId = (int) $bounds->max_id;

        for ($fromId = $minId; $fromId <= $maxId; $fromId += self::CHUNK_SIZE) {
            $toId = min($fromId + self::CHUNK_SIZE - 1, $maxId);
            $callback($fromId, $toId);
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('inventory_transactions')) {
            if (Schema::hasIndex('inventory_transactions', 'idx_inv_tx_tenant_branch_id')) {
                Schema::table('inventory_transactions', function (Blueprint $table) {
                    $table->dropIndex('idx_inv_tx_tenant_branch_id');
                });
            }

            if (Schema::hasColumn('inventory_transactions', 'tenant_id')) {
                Schema::table('inventory_transactions', function (Blueprint $table) {
                    $table->dropColumn('tenant_id');
                });
            }
        }

        if (Schema::hasTable('warranties')) {
            if (Schema::hasIndex('warranties', 'idx_warranties_tenant_status_end')) {
                Schema::table('warranties', function (Blueprint $table) {
                    $table->dropIndex('idx_warranties_tenant_status_end');
                });
            }

            if (Schema::hasIndex('warranties', 'idx_warranties_tenant_id')) {
                Schema::table('warranties', function (Blueprint $table) {
                    $table->dropIndex('idx_warranties_tenant_id');
                });
            }

            if (Schema::hasColumn('warranties', 'tenant_id')) {
                Schema::table('warranties', function (Blueprint $table) {
                    $table->dropColumn('tenant_id');
                });
            }
        }
    }
};
