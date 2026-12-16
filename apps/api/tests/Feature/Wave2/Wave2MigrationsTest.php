<?php

namespace Tests\Feature\Wave2;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Models\RepairOrder;
use App\Models\Tenant;
use App\Models\User;
use App\Models\Warranty;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class Wave2MigrationsTest extends TestCase
{
    use DatabaseTransactions;

    public function test_wave2_composite_indexes_and_tenant_id_columns_exist(): void
    {
        $expectedIndexes = [
            'repair_orders'          => ['idx_ro_tenant_branch_id', 'idx_ro_tenant_id', 'idx_ro_tenant_branch_status_handed', 'idx_ro_tenant_tech_created', 'idx_ro_tenant_creator_created', 'idx_ro_tenant_branch_special_parts', 'idx_ro_tenant_customer_id'],
            'payments'               => ['idx_pay_tenant_id', 'idx_pay_tenant_status_paid_at_v2', 'idx_pay_tenant_created'],
            'notifications'          => ['idx_notif_tenant_id', 'idx_notif_tenant_branch_role_id'],
            'audit_logs'             => ['idx_audit_tenant_id', 'idx_audit_tenant_action_id'],
            'work_shifts'            => ['idx_work_shifts_tenant_status_opened'],
            'cash_transactions'      => ['idx_cash_tx_tenant_branch_id'],
            'inventory_transactions' => ['idx_inv_tx_branch_created', 'idx_inv_tx_tenant_branch_id'],
            'warranties'             => ['idx_warranties_order_status_end', 'idx_warranties_tenant_status_end', 'idx_warranties_tenant_id'],
            'warranty_claims'        => ['idx_wc_warranty_status'],
            'customers'              => ['idx_customers_tenant_id'],
            'parts'                  => ['idx_parts_tenant_active_name'],
            'quote_items'            => ['idx_quote_items_quote_part'],
            'repair_quotes'          => ['idx_rq_tenant_status_id'],
            'shipments'              => ['idx_shipments_tenant_status_id'],
            'sepay_transactions'     => ['idx_sepay_created_at'],
            'saas_invoices'          => ['idx_saas_inv_status_id'],
        ];

        foreach ($expectedIndexes as $table => $indexes) {
            foreach ($indexes as $indexName) {
                $this->assertTrue(
                    Schema::hasIndex($table, $indexName),
                    "Expected index {$indexName} on table {$table} to exist."
                );
            }
        }

        $this->assertTrue(Schema::hasColumn('warranties', 'tenant_id'));
        $this->assertTrue(Schema::hasColumn('inventory_transactions', 'tenant_id'));
        $this->assertTrue(Schema::hasColumn('payments', 'tenant_id'));
    }

    public function test_wave2_duplicate_indexes_were_dropped(): void
    {
        $dropped = [
            'notifications'       => ['idx_notif_user_read', 'idx_notif_branch_read'],
            'telegram_recipients' => ['idx_tg_connect_token'],
            'tenants'             => ['tenants_code_index', 'tenants_status_index'],
            'saas_invoices'       => ['saas_invoices_reference_code_index'],
            'sepay_transactions'  => ['sepay_transactions_sepay_transaction_id_index'],
            'payments'            => ['idx_pay_status'],
            'goods_receipts'      => ['idx_goods_receipts_tenant_branch'],
            'suppliers'           => ['idx_suppliers_tenant'],
        ];

        foreach ($dropped as $table => $indexes) {
            foreach ($indexes as $indexName) {
                $this->assertFalse(
                    Schema::hasIndex($table, $indexName),
                    "Expected duplicate index {$indexName} on table {$table} to be dropped."
                );
            }
        }
    }

    public function test_warranty_and_inventory_transaction_auto_populate_tenant_id_on_create(): void
    {
        $uid = substr(md5(uniqid('w2m_', true)), 0, 8);

        $tenant = Tenant::create([
            'code'   => "w2m_{$uid}",
            'name'   => 'Wave2 Migration Store',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $branch = Branch::forceCreate([
            'tenant_id' => $tenant->id,
            'name'      => 'CN W2M',
            'code'      => "BRW2M_{$uid}",
            'phone'     => '0901234567',
            'address'   => 'HCM',
            'is_active' => true,
        ]);

        $user = User::forceCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'name'      => 'Admin W2M',
            'email'     => "admin_w2m_{$uid}@podscare.vn",
            'phone'     => '091' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'admin',
            'is_active' => true,
        ]);

        $customer = Customer::create([
            'tenant_id' => $tenant->id,
            'name'      => 'Khach W2M',
            'phone'     => '092' . random_int(1000000, 9999999),
        ]);

        $device = DeviceModel::create([
            'name'       => "AirPods W2M {$uid}",
            'model_code' => "APW2M_{$uid}",
            'category'   => 'AirPods',
        ]);

        $order = RepairOrder::create([
            'tenant_id'          => $tenant->id,
            'branch_id'          => $branch->id,
            'customer_id'        => $customer->id,
            'device_model_id'    => $device->id,
            'order_code'         => "W2M-{$uid}",
            'issue_description'  => 'Test auto tenant_id',
            'status'             => 'completed',
            'created_by_user_id' => $user->id,
        ]);

        // Create Warranty WITHOUT explicit tenant_id -> must auto-populate from repair_order_id
        $warranty = Warranty::create([
            'warranty_code'   => "WR-W2M-{$uid}",
            'repair_order_id' => $order->id,
            'customer_id'     => $customer->id,
            'device_model_id' => $device->id,
            'coverage_item'   => 'Pin tai nghe',
            'start_date'      => now()->toDateString(),
            'duration_days'   => 90,
            'end_date'        => now()->addDays(90)->toDateString(),
            'status'          => 'active',
        ]);

        $this->assertSame($tenant->id, (int) $warranty->fresh()->tenant_id);

        // Create InventoryTransaction WITHOUT explicit tenant_id -> must auto-populate from part_id
        $part = Part::create([
            'tenant_id'        => $tenant->id,
            'sku'              => "SKU-W2M-{$uid}",
            'name'             => 'Pin W2M',
            'category'         => 'AirPods',
            'storage_location' => 'A1',
            'stock_quantity'   => 20,
            'min_stock_alert'  => 5,
            'cost_price'       => 100000,
            'retail_price'     => 250000,
            'unit'             => 'viên',
            'is_active'        => true,
        ]);

        $tx = InventoryTransaction::create([
            'transaction_code'   => "INV-W2M-{$uid}",
            'part_id'            => $part->id,
            'branch_id'          => $branch->id,
            'repair_order_id'    => $order->id,
            'transaction_type'   => 'export_repair',
            'quantity'           => -1,
            'unit_cost'          => 100000,
            'created_by_user_id' => $user->id,
        ]);

        $this->assertSame($tenant->id, (int) $tx->fresh()->tenant_id);
    }

    public function test_mysql_explain_sees_wave2_composite_indexes(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            $this->markTestSkipped('MySQL EXPLAIN verification runs on mysql driver.');
        }

        $queries = [
            'repair_orders'          => ['EXPLAIN SELECT id, order_code FROM repair_orders WHERE tenant_id = 1 AND branch_id = 1 ORDER BY id DESC LIMIT 15', 'idx_ro_tenant_branch_id'],
            'payments'               => ['EXPLAIN SELECT id, amount FROM payments WHERE tenant_id = 1 AND status = \'paid\' AND paid_at >= \'2026-01-01\'', 'idx_pay_tenant_status_paid_at_v2'],
            'warranties'             => ['EXPLAIN SELECT id, status FROM warranties WHERE tenant_id = 1 AND status = \'active\' AND end_date >= \'2026-01-01\'', 'idx_warranties_tenant_status_end'],
            'inventory_transactions' => ['EXPLAIN SELECT id, quantity FROM inventory_transactions WHERE tenant_id = 1 AND branch_id = 1 ORDER BY id DESC LIMIT 15', 'idx_inv_tx_tenant_branch_id'],
        ];

        foreach ($queries as $table => [$sql, $expectedIndex]) {
            $rows = DB::select($sql);
            $this->assertNotEmpty($rows, "EXPLAIN returned empty for {$table}");
            $possibleKeys = (string) ($rows[0]->possible_keys ?? '');
            $usedKey = (string) ($rows[0]->key ?? '');
            $this->assertTrue(
                str_contains($possibleKeys, $expectedIndex) || $usedKey === $expectedIndex,
                "Expected {$expectedIndex} in EXPLAIN for {$table}, got key='{$usedKey}', possible_keys='{$possibleKeys}'"
            );
        }
    }
}
