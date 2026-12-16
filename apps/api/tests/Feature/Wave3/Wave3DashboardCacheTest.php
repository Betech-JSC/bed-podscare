<?php

namespace Tests\Feature\Wave3;

use App\Models\Branch;
use App\Models\CashTransaction;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\Payment;
use App\Models\RepairOrder;
use App\Models\SaasInvoice;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WorkShift;
use App\Services\DashboardCacheService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class Wave3DashboardCacheTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
    }

    private function createTenantWithAdmin(string $prefix = 'W3'): array
    {
        $suffix = Str::upper(Str::random(5));

        $tenant = Tenant::create([
            'code'          => $prefix . '_' . $suffix,
            'name'          => "Cửa hàng {$prefix} {$suffix}",
            'slug'          => strtolower($prefix . '-' . $suffix),
            'status'        => 'active',
            'plan'          => 'trial',
            'billing_cycle' => 'monthly',
            'expires_at'    => now()->addDays(30),
        ]);

        $branchA = Branch::create([
            'tenant_id' => $tenant->id,
            'code'      => $prefix . 'A_' . $suffix,
            'name'      => "Chi nhánh A {$suffix}",
            'address'   => '123 Đường Test',
            'phone'     => '0901' . rand(100000, 999999),
            'is_active' => true,
        ]);

        $branchB = Branch::create([
            'tenant_id' => $tenant->id,
            'code'      => $prefix . 'B_' . $suffix,
            'name'      => "Chi nhánh B {$suffix}",
            'address'   => '456 Đường Test',
            'phone'     => '0902' . rand(100000, 999999),
            'is_active' => true,
        ]);

        $admin = User::forceCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'name'      => "Admin {$suffix}",
            'email'     => strtolower("admin_{$prefix}_{$suffix}@test.local"),
            'phone'     => '0903' . rand(100000, 999999),
            'password'  => Hash::make('password123'),
            'role'      => 'admin',
            'is_active' => true,
        ]);

        return [$tenant, $branchA, $branchB, $admin];
    }

    private function createSuperAdmin(): User
    {
        $suffix = Str::upper(Str::random(5));

        return User::forceCreate([
            'tenant_id' => null,
            'branch_id' => null,
            'name'      => "SuperAdmin {$suffix}",
            'email'     => strtolower("super_{$suffix}@test.local"),
            'phone'     => '0900' . rand(100000, 999999),
            'password'  => Hash::make('password123'),
            'role'      => 'super_admin',
            'is_active' => true,
        ]);
    }

    private function createRepairOrder(Tenant $tenant, Branch $branch, User $user): RepairOrder
    {
        $suffix = Str::upper(Str::random(6));

        $customer = Customer::create([
            'tenant_id' => $tenant->id,
            'name'      => "Khách {$suffix}",
            'phone'     => '098' . rand(1000000, 9999999),
        ]);

        $device = DeviceModel::withoutGlobalScopes()->first()
            ?? DeviceModel::create([
                'tenant_id' => $tenant->id,
                'name'      => 'AirPods Pro 2',
                'brand'     => 'Apple',
                'category'  => 'airpods',
                'is_active' => true,
            ]);

        return RepairOrder::create([
            'tenant_id'          => $tenant->id,
            'branch_id'          => $branch->id,
            'order_code'         => 'ORD-' . $suffix,
            'customer_id'        => $customer->id,
            'device_model_id'    => $device->id,
            'created_by_user_id' => $user->id,
            'issue_description'  => 'Lỗi pin test wave 3',
            'status'             => 'intake',
            'total_price'        => 500000,
        ]);
    }

    public function test_dashboard_cache_service_hit_miss_tenant_branch_isolation_and_invalidation(): void
    {
        $callsA1 = 0;
        $callsA2 = 0;
        $callsB1 = 0;

        $v1 = DashboardCacheService::remember('kpi', 'summary', 101, 1, ['b' => 2, 'a' => 1], 60, function () use (&$callsA1) {
            $callsA1++;

            return ['tenant' => 101, 'branch' => 1, 'run' => $callsA1];
        });

        // Reversed param order should still hit same cache key
        $v2 = DashboardCacheService::remember('kpi', 'summary', 101, 1, ['a' => 1, 'b' => 2], 60, function () use (&$callsA1) {
            $callsA1++;

            return ['tenant' => 101, 'branch' => 1, 'run' => $callsA1];
        });

        $this->assertSame(1, $callsA1);
        $this->assertSame($v1, $v2);

        // Different branch on same tenant must NOT collide
        $branch2 = DashboardCacheService::remember('kpi', 'summary', 101, 2, ['a' => 1, 'b' => 2], 60, function () use (&$callsA2) {
            $callsA2++;

            return ['tenant' => 101, 'branch' => 2, 'run' => $callsA2];
        });
        $this->assertSame(1, $callsA2);
        $this->assertSame(2, $branch2['branch']);

        // Different tenant must NOT collide
        $tenantB = DashboardCacheService::remember('kpi', 'summary', 202, 1, ['a' => 1, 'b' => 2], 60, function () use (&$callsB1) {
            $callsB1++;

            return ['tenant' => 202, 'branch' => 1, 'run' => $callsB1];
        });
        $this->assertSame(1, $callsB1);
        $this->assertSame(202, $tenantB['tenant']);

        // Invalidate tenant 101 scope 'kpi' -> tenant 101 recomputes, tenant 202 remains cached
        DashboardCacheService::invalidate(101, ['kpi']);

        $v3 = DashboardCacheService::remember('kpi', 'summary', 101, 1, ['a' => 1, 'b' => 2], 60, function () use (&$callsA1) {
            $callsA1++;

            return ['tenant' => 101, 'branch' => 1, 'run' => $callsA1];
        });
        $tenantBAgain = DashboardCacheService::remember('kpi', 'summary', 202, 1, ['a' => 1, 'b' => 2], 60, function () use (&$callsB1) {
            $callsB1++;

            return ['tenant' => 202, 'branch' => 1, 'run' => $callsB1];
        });

        $this->assertSame(2, $callsA1);
        $this->assertSame(2, $v3['run']);
        $this->assertSame(1, $callsB1);
        $this->assertSame(1, $tenantBAgain['run']);
    }

    public function test_shifts_current_caches_and_invalidates_on_shift_payment_and_cash_mutations(): void
    {
        [$tenant, $branchA, $branchB, $admin] = $this->createTenantWithAdmin('SHF');
        Sanctum::actingAs($admin);

        // 1. Initial call (no shift) -> populates cache
        $res1 = $this->getJson("/api/v1/shifts/current?branch_id={$branchA->id}");
        $res1->assertOk()->assertJsonPath('has_active_shift', false);

        // 2. Second call -> cache hit (0 DB queries executed inside ShiftService)
        DB::flushQueryLog();
        DB::enableQueryLog();
        $res2 = $this->getJson("/api/v1/shifts/current?branch_id={$branchA->id}");
        $cachedQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $res2->assertOk()->assertJsonPath('has_active_shift', false);
        $this->assertSame(0, $cachedQueries, 'Expected 0 DB queries on cached /shifts/current hit');

        // 3. Open a WorkShift -> auto-invalidates 'shift' scope
        $shift = WorkShift::create([
            'tenant_id'       => $tenant->id,
            'branch_id'       => $branchA->id,
            'cashier_id'      => $admin->id,
            'shift_code'      => 'CA-W3-' . Str::upper(Str::random(4)),
            'opened_at'       => now(),
            'opening_balance' => 1000000,
            'status'          => 'open',
        ]);

        $res3 = $this->getJson("/api/v1/shifts/current?branch_id={$branchA->id}");
        $res3->assertOk()
            ->assertJsonPath('has_active_shift', true)
            ->assertJsonPath('data.id', $shift->id);

        // Branch B remains isolated (still no active shift)
        $resBranchB = $this->getJson("/api/v1/shifts/current?branch_id={$branchB->id}");
        $resBranchB->assertOk()->assertJsonPath('has_active_shift', false);

        // 4. Create CashTransaction -> auto-invalidates 'shift' and 'kpi'
        $shiftVerBeforeCash = DashboardCacheService::version('shift', $tenant->id);
        $kpiVerBeforeCash = DashboardCacheService::version('kpi', $tenant->id);

        CashTransaction::create([
            'tenant_id'          => $tenant->id,
            'branch_id'          => $branchA->id,
            'shift_id'           => $shift->id,
            'transaction_code'   => 'CT-W3-' . Str::upper(Str::random(6)),
            'created_by_user_id' => $admin->id,
            'type'               => 'expense',
            'category'           => 'operating',
            'amount'             => 50000,
            'payment_method'     => 'cash',
            'notes'              => 'Chi test wave 3',
        ]);

        $this->assertGreaterThan($shiftVerBeforeCash, DashboardCacheService::version('shift', $tenant->id));
        $this->assertGreaterThan($kpiVerBeforeCash, DashboardCacheService::version('kpi', $tenant->id));

        // 5. Create Payment -> auto-invalidates 'shift' and 'kpi'
        $order = $this->createRepairOrder($tenant, $branchA, $admin);
        $shiftVerBeforePay = DashboardCacheService::version('shift', $tenant->id);
        $kpiVerBeforePay = DashboardCacheService::version('kpi', $tenant->id);

        Payment::create([
            'tenant_id'           => $tenant->id,
            'payment_code'        => 'PAY-W3-' . Str::upper(Str::random(6)),
            'repair_order_id'     => $order->id,
            'amount'              => 200000,
            'payment_method'      => 'cash',
            'status'              => 'paid',
            'paid_at'             => now(),
            'received_by_user_id' => $admin->id,
        ]);

        $this->assertGreaterThan($shiftVerBeforePay, DashboardCacheService::version('shift', $tenant->id));
        $this->assertGreaterThan($kpiVerBeforePay, DashboardCacheService::version('kpi', $tenant->id));

        // 6. ?fresh=1 and ?no_cache=1 bypass cache (executes DB queries)
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson("/api/v1/shifts/current?branch_id={$branchA->id}&fresh=1")->assertOk();
        $freshQueries = count(DB::getQueryLog());
        DB::flushQueryLog();
        $this->getJson("/api/v1/shifts/current?branch_id={$branchA->id}&no_cache=1")->assertOk();
        $noCacheQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertGreaterThan(0, $freshQueries);
        $this->assertGreaterThan(0, $noCacheQueries);
    }

    public function test_platform_stats_and_saas_current_cache_and_invalidate_on_tenant_and_invoice(): void
    {
        [$tenant, , , $admin] = $this->createTenantWithAdmin('PLT');
        $superAdmin = $this->createSuperAdmin();

        // 1. Platform endpoints hit cache on 2nd request
        Sanctum::actingAs($superAdmin);
        $dash1 = $this->getJson('/api/v1/platform/dashboard-stats')->assertOk();
        $initialTenants = (int) $dash1->json('data.total_tenants');

        $bill1 = $this->getJson('/api/v1/platform/billing-stats')->assertOk();
        $initialStores = (int) $bill1->json('data.total_stores_count');

        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson('/api/v1/platform/dashboard-stats')->assertOk();
        $this->getJson('/api/v1/platform/billing-stats')->assertOk();
        $platformCachedQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame(0, $platformCachedQueries, 'Expected 0 DB queries on cached platform stats');

        // 2. Creating a Tenant auto-invalidates 'platform' and updates totals immediately
        $suffix = Str::upper(Str::random(5));
        $newTenant = Tenant::create([
            'code'          => 'NEW_' . $suffix,
            'name'          => "Cửa hàng Mới {$suffix}",
            'slug'          => strtolower('new-' . $suffix),
            'status'        => 'active',
            'plan'          => 'trial',
            'billing_cycle' => 'monthly',
        ]);

        $dash2 = $this->getJson('/api/v1/platform/dashboard-stats')->assertOk();
        $this->assertSame($initialTenants + 1, (int) $dash2->json('data.total_tenants'));

        $bill2 = $this->getJson('/api/v1/platform/billing-stats')->assertOk();
        $this->assertSame($initialStores + 1, (int) $bill2->json('data.total_stores_count'));

        // 3. SaaS current caches and auto-invalidates on Tenant update & SaasInvoice create
        Sanctum::actingAs($admin);
        $saas1 = $this->getJson('/api/v1/saas/current')->assertOk();
        $this->assertSame($tenant->name, $saas1->json('data.tenant.name'));

        $saasVerBefore = DashboardCacheService::version('saas', $tenant->id);
        $platformVerBefore = DashboardCacheService::version('platform', 0);

        SaasInvoice::create([
            'tenant_id'      => $tenant->id,
            'plan_id'        => 'trial',
            'amount'         => 0,
            'billing_cycle'  => 'monthly',
            'reference_code' => 'INV-W3-' . Str::upper(Str::random(6)),
            'status'         => 'pending',
        ]);

        $this->assertGreaterThan($saasVerBefore, DashboardCacheService::version('saas', $tenant->id));
        $this->assertGreaterThan($platformVerBefore, DashboardCacheService::version('platform', 0));

        // Update tenant name -> SaaS cache busts and reflects new name immediately
        $tenant->update(['name' => 'Tên Mới Wave 3']);
        $admin->unsetRelation('tenant');
        $saas2 = $this->getJson('/api/v1/saas/current')->assertOk();
        $this->assertSame('Tên Mới Wave 3', $saas2->json('data.tenant.name'));
    }

    public function test_repair_order_hooks_invalidate_correctly(): void
    {
        [$tenantA, $branchA, , $adminA] = $this->createTenantWithAdmin('THA');
        [$tenantB] = $this->createTenantWithAdmin('THB');

        // Creating a RepairOrder invalidates 'kpi' (for tenantA and super_admin tenant=0), 'shift', 'saas', 'platform' for tenantA, NOT tenantB
        $kpiVerABefore = DashboardCacheService::version('kpi', $tenantA->id);
        $kpiVer0Before = DashboardCacheService::version('kpi', 0);
        $shiftVerABefore = DashboardCacheService::version('shift', $tenantA->id);
        $saasVerABefore = DashboardCacheService::version('saas', $tenantA->id);
        $platformVerBefore = DashboardCacheService::version('platform', 0);
        $kpiVerBBefore = DashboardCacheService::version('kpi', $tenantB->id);

        $this->createRepairOrder($tenantA, $branchA, $adminA);

        $this->assertGreaterThan($kpiVerABefore, DashboardCacheService::version('kpi', $tenantA->id));
        $this->assertGreaterThan($kpiVer0Before, DashboardCacheService::version('kpi', 0));
        $this->assertGreaterThan($shiftVerABefore, DashboardCacheService::version('shift', $tenantA->id));
        $this->assertGreaterThan($saasVerABefore, DashboardCacheService::version('saas', $tenantA->id));
        $this->assertGreaterThan($platformVerBefore, DashboardCacheService::version('platform', 0));
        $this->assertSame($kpiVerBBefore, DashboardCacheService::version('kpi', $tenantB->id));
    }
}
