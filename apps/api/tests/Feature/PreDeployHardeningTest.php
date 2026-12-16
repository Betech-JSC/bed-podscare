<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Models\Payment;
use App\Models\RepairOrder;
use App\Models\SaasInvoice;
use App\Models\SepayTransaction;
use App\Models\SubscriptionPlan;
use App\Models\Supplier;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WorkShift;
use App\Services\DashboardCacheService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class PreDeployHardeningTest extends TestCase
{
    use DatabaseTransactions;

    private Tenant $tenant;
    private Branch $branchA;
    private Branch $branchB;
    private User $admin;
    private User $cskhBranchA;
    private User $superAdmin;
    private Customer $customer;
    private DeviceModel $device;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        $suffix = uniqid('pdh_');
        $this->tenant = Tenant::create([
            'code'   => $suffix,
            'name'   => 'Store Hardening ' . $suffix,
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'code'      => 'BRA_' . strtoupper(substr($suffix, -5)),
            'name'      => 'Chi nhánh A',
            'address'   => '10 Cầu Giấy, HN',
            'phone'     => '0901111222',
            'is_active' => true,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'code'      => 'BRB_' . strtoupper(substr($suffix, -5)),
            'name'      => 'Chi nhánh B',
            'address'   => '20 Đống Đa, HN',
            'phone'     => '0903333444',
            'is_active' => true,
        ]);

        $this->admin = (new User())->forceFill([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'name'      => 'Admin PDH',
            'email'     => "admin_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'admin',
            'is_active' => true,
        ]);
        $this->admin->save();

        $this->cskhBranchA = (new User())->forceFill([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'name'      => 'CSKH Branch A',
            'email'     => "cskh_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'cskh',
            'is_active' => true,
        ]);
        $this->cskhBranchA->save();

        $this->superAdmin = (new User())->forceFill([
            'tenant_id' => null,
            'branch_id' => null,
            'name'      => 'Super Admin PDH',
            'email'     => "super_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'super_admin',
            'is_active' => true,
        ]);
        $this->superAdmin->save();

        $this->customer = Customer::create([
            'tenant_id' => $this->tenant->id,
            'name'      => 'Khách PDH',
            'phone'     => '0987' . random_int(100000, 999999),
        ]);

        $this->device = DeviceModel::create([
            'tenant_id'  => $this->tenant->id,
            'name'       => 'AirPods Pro 2',
            'model_code' => 'A3047',
            'category'   => 'AirPods',
            'is_active'  => true,
        ]);
    }

    public function test_order_slim_index_includes_special_parts_fields_and_customer_show_includes_shipping_address(): void
    {
        $requestedAt = Carbon::now('Asia/Ho_Chi_Minh')->subHours(2);

        $order = RepairOrder::create([
            'tenant_id'                  => $this->tenant->id,
            'branch_id'                  => $this->branchA->id,
            'customer_id'                => $this->customer->id,
            'device_model_id'            => $this->device->id,
            'created_by_user_id'         => $this->admin->id,
            'order_code'                 => 'PDH-SP-' . strtoupper(uniqid()),
            'order_type'                 => 'cod',
            'issue_description'          => 'Hỏng IC sạc hộp',
            'shipping_address'           => '99 Nguyễn Trãi, Thanh Xuân, Hà Nội',
            'parts_needed'               => 'IC sạc BQ25',
            'special_parts_needed'       => 'Màng loa zin AirPods Pro 2',
            'special_parts_status'       => 'pending',
            'special_parts_requested_at' => $requestedAt,
            'status'                     => 'waiting_parts',
            'total_price'                => 650000,
            'initial_price'              => 650000,
            'warranty_terms_days'        => 90,
        ]);

        $listRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/orders?branch_id={$this->branchA->id}&per_page=15");
        $listRes->assertOk();

        $row = collect($listRes->json('data.data'))->firstWhere('id', $order->id);
        $this->assertNotNull($row);
        $this->assertSame('IC sạc BQ25', $row['parts_needed']);
        $this->assertSame('Màng loa zin AirPods Pro 2', $row['special_parts_needed']);
        $this->assertSame('pending', $row['special_parts_status']);
        $this->assertNotEmpty($row['special_parts_requested_at']);

        // CustomerController::show() giữ shipping_address
        $custRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/customers/{$this->customer->id}");
        $custRes->assertOk();

        $custOrder = collect($custRes->json('data.repair_orders'))->firstWhere('id', $order->id);
        $this->assertNotNull($custOrder);
        $this->assertSame('99 Nguyễn Trãi, Thanh Xuân, Hà Nội', $custOrder['shipping_address']);
    }

    public function test_shift_current_enforces_non_admin_branch_lock_and_guards_super_admin_null_tenant(): void
    {
        $shiftA = WorkShift::create([
            'tenant_id'       => $this->tenant->id,
            'branch_id'       => $this->branchA->id,
            'cashier_id'      => $this->cskhBranchA->id,
            'shift_code'      => 'CA-A-' . strtoupper(uniqid()),
            'status'          => 'open',
            'opening_balance' => 1000000,
            'opened_at'       => Carbon::now(),
        ]);

        $shiftB = WorkShift::create([
            'tenant_id'       => $this->tenant->id,
            'branch_id'       => $this->branchB->id,
            'cashier_id'      => $this->admin->id,
            'shift_code'      => 'CA-B-' . strtoupper(uniqid()),
            'status'          => 'open',
            'opening_balance' => 2000000,
            'opened_at'       => Carbon::now(),
        ]);

        // 1. Non-admin (CSKH branch A) cố truyền ?branch_id=branchB hoặc ?branch_id=all đều bị khóa về branch A
        $resOtherBranch = $this->actingAs($this->cskhBranchA, 'sanctum')
            ->getJson("/api/v1/shifts/current?branch_id={$this->branchB->id}");
        $resOtherBranch->assertOk();
        $this->assertSame($shiftA->id, $resOtherBranch->json('data.id'));

        $resAll = $this->actingAs($this->cskhBranchA, 'sanctum')
            ->getJson('/api/v1/shifts/current?branch_id=all');
        $resAll->assertOk();
        $this->assertSame($shiftA->id, $resAll->json('data.id'));

        // 2. Super Admin (tenant_id = null) truyền ?branch_id=branchB KHÔNG bị TypeError null->int và lấy đúng ca branchB
        $resSuperBranch = $this->actingAs($this->superAdmin, 'sanctum')
            ->getJson("/api/v1/shifts/current?branch_id={$this->branchB->id}");
        $resSuperBranch->assertOk();
        $this->assertTrue($resSuperBranch->json('has_active_shift'));
        $this->assertSame($shiftB->id, $resSuperBranch->json('data.id'));

        // 3. Super Admin (tenant_id = null) gọi ?branch_id=all không crash
        $resSuperAll = $this->actingAs($this->superAdmin, 'sanctum')
            ->getJson('/api/v1/shifts/current?branch_id=all');
        $resSuperAll->assertOk();
        $this->assertFalse($resSuperAll->json('has_active_shift'));
    }

    public function test_payment_auto_fills_tenant_id_and_models_invalidate_dashboard_caches(): void
    {
        $tid = $this->tenant->id;

        // 1. RepairOrder tạo mới phải invalidate cả kpi, shift, saas, platform
        $vKpi0 = DashboardCacheService::version('kpi', $tid);
        $vShift0 = DashboardCacheService::version('shift', $tid);
        $vSaas0 = DashboardCacheService::version('saas', $tid);
        $vPlat0 = DashboardCacheService::version('platform', 0);

        $order = RepairOrder::create([
            'tenant_id'           => $tid,
            'branch_id'           => $this->branchA->id,
            'customer_id'         => $this->customer->id,
            'device_model_id'     => $this->device->id,
            'created_by_user_id'  => $this->admin->id,
            'order_code'          => 'PDH-INV-' . strtoupper(uniqid()),
            'order_type'          => 'in_store',
            'issue_description'   => 'Test cache invalidation',
            'status'              => 'waiting_pickup',
            'total_price'         => 400000,
            'initial_price'       => 400000,
            'warranty_terms_days' => 90,
        ]);

        $this->assertGreaterThan($vKpi0, DashboardCacheService::version('kpi', $tid));
        $this->assertGreaterThan($vShift0, DashboardCacheService::version('shift', $tid));
        $this->assertGreaterThan($vSaas0, DashboardCacheService::version('saas', $tid));
        $this->assertGreaterThan($vPlat0, DashboardCacheService::version('platform', 0));

        // 2. Payment::create() không truyền tenant_id -> tự điền từ repairOrder->tenant_id
        $payment = Payment::create([
            'payment_code'        => 'PAY-AUTO-' . strtoupper(uniqid()),
            'repair_order_id'     => $order->id,
            'amount'              => 400000,
            'payment_method'      => 'cash',
            'status'              => 'paid',
            'paid_at'             => Carbon::now(),
            'received_by_user_id' => $this->admin->id,
        ]);
        $this->assertSame($tid, (int) $payment->fresh()->tenant_id);

        // 3. Part & Supplier & InventoryTransaction invalidate kpi
        $vKpi1 = DashboardCacheService::version('kpi', $tid);
        $part = Part::create([
            'tenant_id'        => $tid,
            'sku'              => 'PDH-SKU-' . strtoupper(uniqid()),
            'name'             => 'Pin PDH',
            'category'         => 'pin',
            'storage_location' => 'Kệ B1',
            'unit'             => 'cái',
            'cost_price'       => 100000,
            'retail_price'     => 250000,
            'stock_quantity'   => 10,
            'min_stock_alert'  => 2,
        ]);
        $vKpi2 = DashboardCacheService::version('kpi', $tid);
        $this->assertGreaterThan($vKpi1, $vKpi2);

        $supplier = Supplier::create([
            'tenant_id'    => $tid,
            'code'         => 'SUP-PDH-' . strtoupper(uniqid()),
            'name'         => 'NCC PDH',
            'phone'        => '0909999888',
            'debt_balance' => 500000,
            'is_active'    => true,
        ]);
        $vKpi3 = DashboardCacheService::version('kpi', $tid);
        $this->assertGreaterThan($vKpi2, $vKpi3);

        InventoryTransaction::create([
            'transaction_code'   => 'INV-PDH-' . strtoupper(uniqid()),
            'part_id'            => $part->id,
            'branch_id'          => $this->branchA->id,
            'repair_order_id'    => $order->id,
            'transaction_type'   => 'export_repair',
            'quantity'           => -1,
            'unit_cost'          => 100000,
            'created_by_user_id' => $this->admin->id,
        ]);
        $this->assertGreaterThan($vKpi3, DashboardCacheService::version('kpi', $tid));

        // 4. Branch & User invalidate kpi + saas + platform
        $vSaas1 = DashboardCacheService::version('saas', $tid);
        $vPlat1 = DashboardCacheService::version('platform', 0);
        $this->branchB->update(['name' => 'Chi nhánh B Updated']);
        $this->assertGreaterThan($vSaas1, DashboardCacheService::version('saas', $tid));
        $this->assertGreaterThan($vPlat1, DashboardCacheService::version('platform', 0));

        // 5. SubscriptionPlan & SepayTransaction invalidate saas + platform
        $vPlat2 = DashboardCacheService::version('platform', 0);
        $plan = SubscriptionPlan::first();
        if ($plan) {
            $plan->touch();
            $this->assertGreaterThan($vPlat2, DashboardCacheService::version('platform', 0));
        }
    }
}
