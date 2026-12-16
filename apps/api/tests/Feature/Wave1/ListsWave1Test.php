<?php

namespace Tests\Feature\Wave1;

use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\BranchPart;
use App\Models\CashTransaction;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\GoodsReceipt;
use App\Models\GoodsReceiptItem;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Models\Partner;
use App\Models\Payment;
use App\Models\RepairOrder;
use App\Models\RepairQuote;
use App\Models\Shipment;
use App\Models\Supplier;
use App\Models\Tenant;
use App\Models\User;
use App\Models\Warranty;
use App\Models\WorkShift;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class ListsWave1Test extends TestCase
{
    use DatabaseTransactions;

    protected Tenant $tenantA;
    protected Tenant $tenantB;
    protected Branch $branchA1;
    protected Branch $branchA2;
    protected Branch $branchB1;
    protected DeviceModel $device;
    protected User $adminA;
    protected User $techA1;
    protected User $techA2;
    protected User $cskhA1;
    protected User $adminB;
    protected User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $uid = uniqid('w1_', true);

        $this->tenantA = Tenant::create([
            'code'   => 'w1_ta_' . substr(md5($uid), 0, 8),
            'name'   => 'Wave1 Store A',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $this->tenantB = Tenant::create([
            'code'   => 'w1_tb_' . substr(md5($uid . 'b'), 0, 8),
            'name'   => 'Wave1 Store B',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $this->branchA1 = Branch::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'name'      => 'CN Q1 W1',
            'code'      => 'W1A1_' . substr(md5($uid), 0, 6),
            'phone'     => '0901000001',
            'address'   => 'Q1 HCM',
            'is_active' => true,
        ]);

        $this->branchA2 = Branch::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'name'      => 'CN Q3 W1',
            'code'      => 'W1A2_' . substr(md5($uid), 0, 6),
            'phone'     => '0901000002',
            'address'   => 'Q3 HCM',
            'is_active' => true,
        ]);

        $this->branchB1 = Branch::forceCreate([
            'tenant_id' => $this->tenantB->id,
            'name'      => 'CN B1 W1',
            'code'      => 'W1B1_' . substr(md5($uid), 0, 6),
            'phone'     => '0902000001',
            'address'   => 'HN',
            'is_active' => true,
        ]);

        $this->device = DeviceModel::create([
            'name'       => 'AirPods Pro 2 W1 ' . substr(md5($uid), 0, 6),
            'model_code' => 'APP2W1_' . substr(md5($uid), 0, 6),
            'category'   => 'AirPods',
        ]);

        $this->adminA = User::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'name'      => 'Admin A W1',
            'email'     => 'admin_a_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '091' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'admin',
            'is_active' => true,
        ]);

        $this->techA1 = User::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'name'      => 'Tech A1 W1',
            'email'     => 'tech_a1_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '092' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'technician',
            'is_active' => true,
        ]);

        $this->techA2 = User::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'name'      => 'Tech A2 W1',
            'email'     => 'tech_a2_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '093' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'technician',
            'is_active' => true,
        ]);

        $this->cskhA1 = User::forceCreate([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'name'      => 'CSKH A1 W1',
            'email'     => 'cskh_a1_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '094' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'cskh',
            'is_active' => true,
        ]);

        $this->adminB = User::forceCreate([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB1->id,
            'name'      => 'Admin B W1',
            'email'     => 'admin_b_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '095' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'admin',
            'is_active' => true,
        ]);

        $this->superAdmin = User::forceCreate([
            'tenant_id' => null,
            'branch_id' => null,
            'name'      => 'Super Admin W1',
            'email'     => 'super_' . substr(md5($uid), 0, 8) . '@podscare.vn',
            'phone'     => '096' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'super_admin',
            'is_active' => true,
        ]);
    }

    public function test_list_endpoints_default_15_clamp_100_and_allow_opt_in_all(): void
    {
        // Seed 18 suppliers for Tenant A to test default=15, clamp=100, and all=true
        for ($i = 1; $i <= 18; $i++) {
            Supplier::create([
                'tenant_id'    => $this->tenantA->id,
                'code'         => 'W1SUP-' . str_pad((string) $i, 3, '0', STR_PAD_LEFT) . '-' . substr(uniqid(), -3),
                'name'         => "NCC Wave1 #{$i}",
                'phone'        => '0908' . str_pad((string) $i, 6, '0', STR_PAD_LEFT),
                'debt_balance' => 0,
                'is_active'    => true,
            ]);
        }

        // Default per_page = 15
        $resDefault = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/suppliers');
        $resDefault->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.per_page', 15)
            ->assertJsonPath('data.total', 18)
            ->assertJsonCount(15, 'data.data');

        // Numeric clamp: per_page=500 -> clamped to 100
        $resClamp = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/suppliers?per_page=500');
        $resClamp->assertOk()
            ->assertJsonPath('data.per_page', 100)
            ->assertJsonCount(18, 'data.data');

        // Opt-in per_page=all
        $resAll = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/suppliers?per_page=all');
        $resAll->assertOk()
            ->assertJsonPath('data.total', 18)
            ->assertJsonPath('data.last_page', 1)
            ->assertJsonCount(18, 'data.data');

        // Verify per_page=500 clamp on other representative list endpoints
        foreach ([
            '/api/v1/payments',
            '/api/v1/warranties',
            '/api/v1/warranties/claims',
            '/api/v1/quotes',
            '/api/v1/shipments',
            '/api/v1/inventory/parts',
            '/api/v1/inventory/transactions',
            '/api/v1/audit-logs',
            '/api/v1/shifts',
            '/api/v1/cashbook/transactions',
            '/api/v1/users',
            '/api/v1/partners',
            '/api/v1/goods-receipts',
        ] as $endpoint) {
            $res = $this->actingAs($this->adminA, 'sanctum')
                ->getJson("{$endpoint}?per_page=500");
            $res->assertOk()
                ->assertJsonPath('success', true)
                ->assertJsonPath('data.per_page', 100);
        }

        // SuperAdmin platform endpoints clamp
        foreach (['/api/v1/platform/stores', '/api/v1/platform/transactions'] as $endpoint) {
            $res = $this->actingAs($this->superAdmin, 'sanctum')
                ->getJson("{$endpoint}?per_page=500");
            $res->assertOk()
                ->assertJsonPath('success', true)
                ->assertJsonPath('data.per_page', 100);
        }
    }

    public function test_audit_logs_list_returns_has_diff_and_omits_heavy_json_while_show_returns_full(): void
    {
        $logWithDiff = AuditLog::create([
            'tenant_id'      => $this->tenantA->id,
            'user_id'        => $this->adminA->id,
            'user_name'      => $this->adminA->name,
            'action'         => 'order.updated',
            'auditable_type' => 'RepairOrder',
            'auditable_id'   => 999,
            'details'        => 'Cập nhật giá sửa chữa',
            'old_values'     => ['total_price' => 100000],
            'new_values'     => ['total_price' => 250000],
            'metadata'       => ['source' => 'wave1_test'],
            'ip_address'     => '127.0.0.1',
        ]);

        $logWithoutDiff = AuditLog::create([
            'tenant_id'      => $this->tenantA->id,
            'user_id'        => $this->adminA->id,
            'user_name'      => $this->adminA->name,
            'action'         => 'user_login',
            'auditable_type' => 'User',
            'auditable_id'   => $this->adminA->id,
            'details'        => 'Đăng nhập',
            'old_values'     => null,
            'new_values'     => null,
            'metadata'       => ['device' => 'Chrome'],
            'ip_address'     => '127.0.0.1',
        ]);

        $listRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/audit-logs?per_page=15');
        $listRes->assertOk()->assertJsonPath('success', true);

        $rows = collect($listRes->json('data.data'))->keyBy('id');
        $rowWithDiff = $rows->get($logWithDiff->id);
        $rowWithoutDiff = $rows->get($logWithoutDiff->id);

        $this->assertNotNull($rowWithDiff);
        $this->assertTrue($rowWithDiff['has_diff']);
        $this->assertArrayNotHasKey('old_values', $rowWithDiff);
        $this->assertArrayNotHasKey('new_values', $rowWithDiff);
        $this->assertNull($rowWithDiff['metadata']);

        $this->assertNotNull($rowWithoutDiff);
        $this->assertFalse($rowWithoutDiff['has_diff']);
        $this->assertNull($rowWithoutDiff['metadata']);

        // Detail endpoint still returns full diff & metadata
        $showRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/audit-logs/{$logWithDiff->id}");
        $showRes->assertOk()
            ->assertJsonPath('data.id', $logWithDiff->id)
            ->assertJsonPath('data.old_values.total_price', 100000)
            ->assertJsonPath('data.new_values.total_price', 250000)
            ->assertJsonPath('data.metadata.source', 'wave1_test');
    }

    public function test_goods_receipts_list_returns_items_count_without_items_while_show_returns_items(): void
    {
        $supplier = Supplier::create([
            'tenant_id'    => $this->tenantA->id,
            'code'         => 'W1GRSUP-' . substr(uniqid(), -4),
            'name'         => 'NCC GR Test',
            'phone'        => '0909111222',
            'debt_balance' => 0,
            'is_active'    => true,
        ]);

        $part = Part::create([
            'tenant_id'       => $this->tenantA->id,
            'sku'             => 'W1GRPART-' . substr(uniqid(), -5),
            'name'            => 'Pin AirPods W1',
            'category'         => 'AirPods',
            'storage_location' => 'A1',
            'stock_quantity'  => 10,
            'min_stock_alert' => 3,
            'cost_price'      => 100000,
            'retail_price'    => 250000,
            'unit'            => 'viên',
            'is_active'       => true,
        ]);

        $receipt = GoodsReceipt::create([
            'tenant_id'          => $this->tenantA->id,
            'branch_id'          => $this->branchA1->id,
            'supplier_id'        => $supplier->id,
            'receipt_code'       => 'GR-W1-' . substr(uniqid(), -5),
            'status'             => 'completed',
            'total_amount'       => 300000,
            'discount_amount'    => 0,
            'final_amount'       => 300000,
            'paid_amount'        => 300000,
            'debt_amount'        => 0,
            'payment_method'     => 'cash',
            'created_by_user_id' => $this->adminA->id,
        ]);

        GoodsReceiptItem::create([
            'goods_receipt_id' => $receipt->id,
            'part_id'          => $part->id,
            'quantity'         => 2,
            'unit_price'       => 100000,
            'total_price'      => 200000,
        ]);
        GoodsReceiptItem::create([
            'goods_receipt_id' => $receipt->id,
            'part_id'          => $part->id,
            'quantity'         => 1,
            'unit_price'       => 100000,
            'total_price'      => 100000,
        ]);

        $listRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/goods-receipts?per_page=15');
        $listRes->assertOk()->assertJsonPath('success', true);

        $row = collect($listRes->json('data.data'))->firstWhere('id', $receipt->id);
        $this->assertNotNull($row);
        $this->assertSame(2, $row['items_count']);
        $this->assertArrayNotHasKey('items', $row);

        // Show returns full items with part
        $showRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/goods-receipts/{$receipt->id}");
        $showRes->assertOk()
            ->assertJsonPath('data.id', $receipt->id)
            ->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.0.part.id', $part->id);
    }

    public function test_users_options_filters_role_and_respects_tenant_and_branch_isolation(): void
    {
        User::forceCreate([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB1->id,
            'name'      => 'Tech B1 W1',
            'email'     => 'tech_b1_' . uniqid() . '@podscare.vn',
            'phone'     => '097' . random_int(1000000, 9999999),
            'password'  => Hash::make('password123'),
            'role'      => 'technician',
            'is_active' => true,
        ]);

        // Admin A sees both branch techs in tenant A, never tenant B
        $adminRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/users/options?role=technician');
        $adminRes->assertOk()->assertJsonPath('success', true);
        $adminIds = collect($adminRes->json('data'))->pluck('id')->all();
        $this->assertContains($this->techA1->id, $adminIds);
        $this->assertContains($this->techA2->id, $adminIds);
        $this->assertNotContains($this->cskhA1->id, $adminIds);
        foreach ($adminRes->json('data') as $u) {
            $this->assertSame($this->tenantA->id, $u['tenant_id']);
        }

        // CSKH A1 (non-admin) only sees techs from branch A1
        $cskhRes = $this->actingAs($this->cskhA1, 'sanctum')
            ->getJson('/api/v1/users/options?role=technician');
        $cskhRes->assertOk();
        $cskhIds = collect($cskhRes->json('data'))->pluck('id')->all();
        $this->assertContains($this->techA1->id, $cskhIds);
        $this->assertNotContains($this->techA2->id, $cskhIds);
    }

    public function test_inventory_parts_options_and_suppliers_options_shape_and_isolation(): void
    {
        $partA = Part::create([
            'tenant_id'       => $this->tenantA->id,
            'sku'             => 'OPT-A-' . substr(uniqid(), -5),
            'name'            => 'Option Part A',
            'category'         => 'AirPods',
            'storage_location' => 'A1',
            'stock_quantity'  => 12,
            'min_stock_alert' => 3,
            'cost_price'      => 90000,
            'retail_price'    => 200000,
            'unit'            => 'viên',
            'is_active'       => true,
        ]);
        BranchPart::create([
            'branch_id'       => $this->branchA1->id,
            'part_id'         => $partA->id,
            'stock_quantity'  => 7,
            'min_stock_alert' => 2,
        ]);

        $partB = Part::create([
            'tenant_id'       => $this->tenantB->id,
            'sku'             => 'OPT-B-' . substr(uniqid(), -5),
            'name'            => 'Option Part B',
            'category'         => 'AirPods',
            'storage_location' => 'A1',
            'stock_quantity'  => 99,
            'min_stock_alert' => 3,
            'cost_price'      => 90000,
            'retail_price'    => 200000,
            'unit'            => 'viên',
            'is_active'       => true,
        ]);

        // Admin sees cost_price and tenant A only
        $adminPartsRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/inventory/parts/options?q=Option+Part');
        $adminPartsRes->assertOk();
        $adminParts = collect($adminPartsRes->json('data'));
        $foundA = $adminParts->firstWhere('id', $partA->id);
        $this->assertNotNull($foundA);
        $this->assertSame(7, (int) $foundA['stock_quantity']);
        $this->assertArrayHasKey('cost_price', $foundA);
        $this->assertNull($adminParts->firstWhere('id', $partB->id));

        // Tech (non-admin) does NOT see cost_price
        $techPartsRes = $this->actingAs($this->techA1, 'sanctum')
            ->getJson('/api/v1/inventory/parts/options?q=Option+Part');
        $techPartsRes->assertOk();
        $foundATech = collect($techPartsRes->json('data'))->firstWhere('id', $partA->id);
        $this->assertNotNull($foundATech);
        $this->assertArrayNotHasKey('cost_price', $foundATech);

        // Suppliers options: tenant isolation + role guard
        $supA = Supplier::create([
            'tenant_id'    => $this->tenantA->id,
            'code'         => 'OPSUPA-' . substr(uniqid(), -4),
            'name'         => 'Opt Supplier A',
            'phone'        => '0901234567',
            'debt_balance' => 50000,
            'is_active'    => true,
        ]);
        $supB = Supplier::create([
            'tenant_id'    => $this->tenantB->id,
            'code'         => 'OPSUPB-' . substr(uniqid(), -4),
            'name'         => 'Opt Supplier B',
            'phone'        => '0907654321',
            'debt_balance' => 0,
            'is_active'    => true,
        ]);

        $supRes = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/suppliers/options?q=Opt+Supplier');
        $supRes->assertOk();
        $supIds = collect($supRes->json('data'))->pluck('id')->all();
        $this->assertContains($supA->id, $supIds);
        $this->assertNotContains($supB->id, $supIds);

        $this->actingAs($this->techA1, 'sanctum')
            ->getJson('/api/v1/suppliers/options')
            ->assertStatus(403);
    }

    public function test_inventory_daily_summary_aggregates_export_repair_and_limits_recent_to_6(): void
    {
        $customer = Customer::create([
            'tenant_id' => $this->tenantA->id,
            'name'      => 'Khách Daily W1',
            'phone'     => '0911' . random_int(100000, 999999),
        ]);

        $order1 = RepairOrder::create([
            'tenant_id'          => $this->tenantA->id,
            'branch_id'          => $this->branchA1->id,
            'customer_id'        => $customer->id,
            'device_model_id'    => $this->device->id,
            'order_code'         => 'W1DS-001-' . substr(uniqid(), -4),
            'issue_description'  => 'Thay pin tai trái',
            'status'             => 'in_repair',
            'created_by_user_id' => $this->adminA->id,
        ]);

        $order2 = RepairOrder::create([
            'tenant_id'          => $this->tenantA->id,
            'branch_id'          => $this->branchA1->id,
            'customer_id'        => $customer->id,
            'device_model_id'    => $this->device->id,
            'order_code'         => 'W1DS-002-' . substr(uniqid(), -4),
            'issue_description'  => 'Thay lưới loa',
            'status'             => 'in_repair',
            'created_by_user_id' => $this->adminA->id,
        ]);

        $part = Part::create([
            'tenant_id'       => $this->tenantA->id,
            'sku'             => 'W1DS-PART-' . substr(uniqid(), -4),
            'name'            => 'Pin Daily Test',
            'category'         => 'AirPods',
            'storage_location' => 'A1',
            'stock_quantity'  => 50,
            'min_stock_alert' => 5,
            'cost_price'      => 80000,
            'retail_price'    => 200000,
            'unit'            => 'viên',
            'is_active'       => true,
        ]);

        $targetDate = Carbon::today('Asia/Ho_Chi_Minh')->toDateString();

        // Create 7 export_repair transactions across 2 orders (total qty = 7 * 2 = 14)
        for ($i = 1; $i <= 7; $i++) {
            InventoryTransaction::create([
                'transaction_code'   => 'W1DS-TX-' . $i . '-' . substr(uniqid(), -4),
                'part_id'            => $part->id,
                'branch_id'          => $this->branchA1->id,
                'repair_order_id'    => $i <= 4 ? $order1->id : $order2->id,
                'transaction_type'   => 'export_repair',
                'quantity'           => -2,
                'unit_cost'          => 80000,
                'notes'              => "Xuất linh kiện #{$i}",
                'created_by_user_id' => $this->adminA->id,
            ]);
        }

        // Also create an import transaction that must NOT be counted
        InventoryTransaction::create([
            'transaction_code'   => 'W1DS-IMP-' . substr(uniqid(), -4),
            'part_id'            => $part->id,
            'branch_id'          => $this->branchA1->id,
            'repair_order_id'    => null,
            'transaction_type'   => 'import',
            'quantity'           => 20,
            'unit_cost'          => 80000,
            'created_by_user_id' => $this->adminA->id,
        ]);

        $res = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/inventory/daily-summary?date={$targetDate}&branch_id={$this->branchA1->id}");

        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.date', $targetDate)
            ->assertJsonPath('data.branch_id', $this->branchA1->id)
            ->assertJsonPath('data.export_repair_count', 7)
            ->assertJsonPath('data.total_deducted_qty', 14)
            ->assertJsonPath('data.order_count', 2)
            ->assertJsonCount(6, 'data.recent_deductions');
    }
}
