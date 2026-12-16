<?php

namespace Tests\Feature\Wave2;

use App\Http\Controllers\Api\V1\KpiController;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\QcInspection;
use App\Models\RepairOrder;
use App\Models\Tenant;
use App\Models\User;
use App\Models\Warranty;
use App\Models\WorkShift;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class Wave2QueryOptimizationTest extends TestCase
{
    use DatabaseTransactions;

    protected Tenant $tenant;
    protected User $admin;
    protected User $superAdmin;
    protected DeviceModel $device;
    protected Customer $customer;

    protected function setUp(): void
    {
        parent::setUp();

        $uid = uniqid();

        $this->tenant = Tenant::create([
            'code'   => 'w2_' . $uid,
            'name'   => 'Store Wave2',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $branch = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'code'      => 'W2B0-' . substr($uid, -5),
            'name'      => 'CN Chính W2',
            'address'   => '1 Lê Lợi',
            'phone'     => '0901000000',
            'is_active' => true,
        ]);

        $this->admin = $this->makeUser($this->tenant->id, $branch->id, 'admin', "w2_admin_{$uid}@test.local");
        $this->superAdmin = $this->makeUser(null, null, 'super_admin', "w2_super_{$uid}@test.local");

        $this->device = DeviceModel::create([
            'tenant_id'    => $this->tenant->id,
            'name'         => 'AirPods Pro 2 W2',
            'category'     => 'AirPods',
            'model_code'   => 'W2-' . substr($uid, -6),
            'manufacturer' => 'Apple',
            'is_active'    => true,
        ]);

        $this->customer = Customer::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'name'      => 'Khách Wave2',
            'phone'     => '093' . rand(1000000, 9999999),
        ]);
    }

    protected function makeUser(?int $tenantId, ?int $branchId, string $role, string $email): User
    {
        $user = new User([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'name'      => ucfirst($role) . ' W2',
            'email'     => $email,
            'phone'     => '097' . rand(1000000, 9999999),
            'password'  => Hash::make('password'),
            'is_active' => true,
        ]);
        $user->role = $role;
        $user->save();

        return $user;
    }

    public function test_shift_aggregated_active_shifts_eliminates_n_plus_1_and_like_vietqr(): void
    {
        $uid = substr(uniqid(), -5);
        $branches = [];
        for ($i = 1; $i <= 4; $i++) {
            $b = Branch::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id,
                'code'      => "W2B{$i}-{$uid}",
                'name'      => "CN {$i}",
                'address'   => "{$i} Nguyễn Huệ",
                'phone'     => "090100000{$i}",
                'is_active' => true,
            ]);
            $branches[] = $b;

            $openedAt = now()->subHours(5 - $i);
            WorkShift::withoutGlobalScopes()->create([
                'tenant_id'       => $this->tenant->id,
                'branch_id'       => $b->id,
                'shift_code'      => "SH-W2-{$i}-{$uid}",
                'cashier_id'      => $this->admin->id,
                'opened_at'       => $openedAt,
                'status'          => 'open',
                'opening_cash'    => 1000000 * $i,
                'system_cash_in'  => 200000 * $i,
                'system_cash_out' => 50000 * $i,
                'expected_cash'   => (1000000 + 200000 - 50000) * $i,
            ]);

            // Completed order AFTER shift opened
            $order = RepairOrder::withoutGlobalScopes()->create([
                'tenant_id'          => $this->tenant->id,
                'branch_id'          => $b->id,
                'customer_id'        => $this->customer->id,
                'device_model_id'    => $this->device->id,
                'created_by_user_id' => $this->admin->id,
                'order_code'         => "FXW2-S{$i}-{$uid}",
                'issue_description'  => 'Thay pin W2',
                'status'             => 'completed',
                'total_price'        => 300000 * $i,
                'handed_over_at'     => $openedAt->copy()->addMinutes(30),
            ]);

            Payment::forceCreate([
                'tenant_id'           => $this->tenant->id,
                'repair_order_id'     => $order->id,
                'payment_code'        => "PAY-W2-{$i}-{$uid}",
                'amount'              => 300000 * $i,
                'payment_method'      => 'bank_transfer',
                'status'              => 'paid',
                'paid_at'             => $openedAt->copy()->addMinutes(25),
                'received_by_user_id' => $this->admin->id,
            ]);

            // Completed order BEFORE shift opened (must be excluded)
            RepairOrder::withoutGlobalScopes()->create([
                'tenant_id'          => $this->tenant->id,
                'branch_id'          => $b->id,
                'customer_id'        => $this->customer->id,
                'device_model_id'    => $this->device->id,
                'created_by_user_id' => $this->admin->id,
                'order_code'         => "FXW2-OLD{$i}-{$uid}",
                'issue_description'  => 'Đơn cũ trước ca',
                'status'             => 'completed',
                'total_price'        => 100000,
                'handed_over_at'     => $openedAt->copy()->subHour(),
            ]);
        }

        DB::enableQueryLog();
        DB::flushQueryLog();
        $res = $this->actingAs($this->admin, 'sanctum')
            ->getJson('/api/v1/shifts/current?branch_id=all');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('has_active_shift', true)
            ->assertJsonPath('data.active_shifts_count', 4)
            ->assertJsonPath('data.orders_completed_count', 4)
            ->assertJsonPath('data.vietqr_total', 3000000); // 300k + 600k + 900k + 1200k

        $sqlList = array_map(fn ($q) => strtolower($q['query']), $queries);
        $paymentQueries = array_filter($sqlList, fn ($sql) => str_contains($sql, 'from `payments`') || str_contains($sql, 'from "payments"'));
        $orderCountQueries = array_filter($sqlList, fn ($sql) => (str_contains($sql, 'from `repair_orders`') || str_contains($sql, 'from "repair_orders"')) && str_contains($sql, 'count(*)'));

        // Must be 1 GROUP BY query each (not 4 N+1 queries) and zero LIKE '%vietqr%'
        $this->assertCount(1, $paymentQueries, 'Expected 1 GROUP BY query on payments for 4 open shifts');
        $this->assertCount(1, $orderCountQueries, 'Expected 1 GROUP BY query on repair_orders for 4 open shifts');
        foreach ($sqlList as $sql) {
            $this->assertStringNotContainsString('%vietqr%', $sql);
        }
    }

    public function test_kpi_staff_removes_correlated_exists_and_works_on_sqlite_without_500(): void
    {
        $uid = substr(uniqid(), -5);
        $tech = $this->makeUser($this->tenant->id, $this->admin->branch_id, 'technician', "w2_tech_{$uid}@test.local");

        $order1 = RepairOrder::withoutGlobalScopes()->create([
            'tenant_id'           => $this->tenant->id,
            'branch_id'           => $this->admin->branch_id,
            'customer_id'         => $this->customer->id,
            'device_model_id'     => $this->device->id,
            'created_by_user_id'  => $this->admin->id,
            'technician_id'       => $tech->id,
            'order_code'          => "FXW2-K1-{$uid}",
            'issue_description'   => 'Thay pin KPI W2',
            'status'              => 'completed',
            'total_price'         => 500000,
            'repair_started_at'   => now()->subMinutes(90),
            'repair_completed_at' => now()->subMinutes(30),
        ]);

        QcInspection::withoutGlobalScopes()->create([
            'tenant_id'       => $this->tenant->id,
            'repair_order_id' => $order1->id,
            'inspector_id'    => $this->admin->id,
            'result'          => 'fail',
            'notes'           => 'Rework',
        ]);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $res = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/staff?technician_id={$tech->id}");
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.technicians.0.total_orders', 1)
            ->assertJsonPath('data.technicians.0.completed', 1)
            ->assertJsonPath('data.technicians.0.rework_needed', 1)
            ->assertJsonPath('data.technicians.0.avg_processing_time_minutes', 60);

        foreach ($queries as $q) {
            $this->assertStringNotContainsString('exists (', strtolower($q['query']), 'KpiController::staff should not use correlated EXISTS subqueries');
        }

        // Verify SQLite compatibility directly (no HTTP 500 from TIMESTAMPDIFF)
        $origDefault = Config::get('database.default');
        Config::set('database.connections.sqlite_w2_test', [
            'driver'   => 'sqlite',
            'database' => ':memory:',
            'prefix'   => '',
        ]);
        Config::set('database.default', 'sqlite_w2_test');
        DB::purge('sqlite_w2_test');

        try {
            Schema::connection('sqlite_w2_test')->create('tenants', function (Blueprint $table) {
                $table->id();
                $table->string('code')->nullable();
                $table->string('name')->nullable();
                $table->timestamps();
            });
            Schema::connection('sqlite_w2_test')->create('branches', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('tenant_id')->nullable();
                $table->string('name');
                $table->string('code')->nullable();
                $table->timestamps();
            });
            Schema::connection('sqlite_w2_test')->create('users', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('tenant_id')->nullable();
                $table->unsignedBigInteger('branch_id')->nullable();
                $table->string('name');
                $table->string('email')->nullable();
                $table->string('phone')->nullable();
                $table->string('role')->default('technician');
                $table->string('avatar_url')->nullable();
                $table->boolean('is_active')->default(true);
                $table->string('password')->nullable();
                $table->timestamps();
            });
            Schema::connection('sqlite_w2_test')->create('repair_orders', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('tenant_id')->nullable();
                $table->unsignedBigInteger('branch_id')->nullable();
                $table->unsignedBigInteger('technician_id')->nullable();
                $table->unsignedBigInteger('created_by_user_id')->nullable();
                $table->string('status')->default('completed');
                $table->string('order_type')->default('in_store');
                $table->unsignedBigInteger('claim_id')->nullable();
                $table->unsignedBigInteger('parent_order_id')->nullable();
                $table->decimal('total_price', 12, 2)->default(0);
                $table->timestamp('tech_accepted_at')->nullable();
                $table->timestamp('repair_started_at')->nullable();
                $table->timestamp('repair_completed_at')->nullable();
                $table->timestamp('qc_passed_at')->nullable();
                $table->timestamps();
            });
            Schema::connection('sqlite_w2_test')->create('qc_inspections', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('tenant_id')->nullable();
                $table->unsignedBigInteger('repair_order_id');
                $table->string('result');
                $table->timestamps();
            });

            $sqliteTenantId = 10;
            DB::table('branches')->insert(['id' => 1, 'tenant_id' => $sqliteTenantId, 'name' => 'CN SQLite', 'code' => 'SQ1']);
            DB::table('users')->insert([
                ['id' => 1, 'tenant_id' => $sqliteTenantId, 'branch_id' => 1, 'name' => 'Admin SQ', 'role' => 'admin', 'is_active' => 1],
                ['id' => 2, 'tenant_id' => $sqliteTenantId, 'branch_id' => 1, 'name' => 'Tech SQ', 'role' => 'technician', 'is_active' => 1],
            ]);
            DB::table('repair_orders')->insert([
                'id'                  => 1,
                'tenant_id'           => $sqliteTenantId,
                'branch_id'           => 1,
                'technician_id'       => 2,
                'created_by_user_id'  => 1,
                'status'              => 'completed',
                'total_price'         => 300000,
                'repair_started_at'   => '2026-12-13 08:00:00',
                'repair_completed_at' => '2026-12-13 08:45:00',
                'created_at'          => '2026-12-13 08:00:00',
                'updated_at'          => '2026-12-13 08:45:00',
            ]);

            $sqliteAdmin = new User(['tenant_id' => $sqliteTenantId, 'branch_id' => 1, 'name' => 'Admin SQ']);
            $sqliteAdmin->id = 1;
            $sqliteAdmin->role = 'admin';
            $sqliteAdmin->exists = true;

            \Illuminate\Support\Facades\Auth::guard('sanctum')->setUser($sqliteAdmin);
            \Illuminate\Support\Facades\Auth::shouldUse('sanctum');
            \App\Models\Scopes\TenantScope::clearCache();

            $req = Request::create('/api/v1/kpi/staff', 'GET');
            $req->setUserResolver(fn () => $sqliteAdmin);
            $sqliteRes = app(KpiController::class)->staff($req);

            $this->assertSame(200, $sqliteRes->getStatusCode());
            $payload = $sqliteRes->getData(true);
            $this->assertTrue($payload['success']);
            $this->assertEquals(45.0, $payload['data']['technicians'][0]['avg_processing_time_minutes']);
        } finally {
            Config::set('database.default', $origDefault);
            DB::purge('sqlite_w2_test');
        }
    }

    public function test_warranty_index_collapses_4_counts_into_1_conditional_aggregate(): void
    {
        $uid = substr(uniqid(), -5);
        $order = RepairOrder::withoutGlobalScopes()->create([
            'tenant_id'          => $this->tenant->id,
            'branch_id'          => $this->admin->branch_id,
            'customer_id'        => $this->customer->id,
            'device_model_id'    => $this->device->id,
            'created_by_user_id' => $this->admin->id,
            'order_code'         => "FXW2-WAR-{$uid}",
            'issue_description'  => 'Bảo hành W2',
            'status'             => 'completed',
            'total_price'        => 300000,
        ]);

        // 1 active (far future), 1 expiring soon (in 3 days), 1 expired
        Warranty::create([
            'warranty_code'   => "WR-A-{$uid}",
            'repair_order_id' => $order->id,
            'customer_id'     => $this->customer->id,
            'device_model_id' => $this->device->id,
            'coverage_item'   => 'Thay pin chính hãng',
            'start_date'      => now()->subDays(10)->toDateString(),
            'end_date'        => now()->addDays(60)->toDateString(),
            'duration_days'   => 70,
            'status'          => 'active',
        ]);
        Warranty::create([
            'warranty_code'   => "WR-S-{$uid}",
            'repair_order_id' => $order->id,
            'customer_id'     => $this->customer->id,
            'device_model_id' => $this->device->id,
            'coverage_item'   => 'Thay loa ANC',
            'start_date'      => now()->subDays(27)->toDateString(),
            'end_date'        => now()->addDays(3)->toDateString(),
            'duration_days'   => 30,
            'status'          => 'active',
        ]);
        Warranty::create([
            'warranty_code'   => "WR-E-{$uid}",
            'repair_order_id' => $order->id,
            'customer_id'     => $this->customer->id,
            'device_model_id' => $this->device->id,
            'coverage_item'   => 'Vệ sinh màng loa',
            'start_date'      => now()->subDays(60)->toDateString(),
            'end_date'        => now()->subDays(5)->toDateString(),
            'duration_days'   => 55,
            'status'          => 'expired',
        ]);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $res = $this->actingAs($this->admin, 'sanctum')->getJson('/api/v1/warranties');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $res->assertOk()
            ->assertJsonPath('data.summary.total', 3)
            ->assertJsonPath('data.summary.active', 2)
            ->assertJsonPath('data.summary.expiring_soon', 1)
            ->assertJsonPath('data.summary.expired', 1);

        $summaryQueries = array_filter($queries, fn ($q) => str_contains(strtolower($q['query']), 'expiring_soon_count'));
        $plainCountQueries = array_filter($queries, fn ($q) => str_contains(strtolower($q['query']), 'from `warranties`') && str_contains(strtolower($q['query']), 'count(*) as aggregate'));
        $this->assertCount(1, $summaryQueries, 'Expected 1 conditional aggregate summary query on warranties');
        $this->assertLessThanOrEqual(1, count($plainCountQueries), 'Only paginator count(*) should run, not 4 separate summary counts');
    }

    public function test_superadmin_and_platform_billing_collapse_sequential_counts(): void
    {
        // 1. SuperAdmin dashboardStats: 1 query on tenants instead of 4
        DB::enableQueryLog();
        DB::flushQueryLog();
        $saRes = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/v1/platform/dashboard-stats');
        $saQueries = DB::getQueryLog();
        DB::disableQueryLog();

        $saRes->assertOk()->assertJsonPath('success', true);
        $tenantQueries = array_filter($saQueries, fn ($q) => str_contains(strtolower($q['query']), 'from `tenants`'));
        $this->assertCount(1, $tenantQueries, 'SuperAdminController::dashboardStats should run 1 conditional aggregate query on tenants');

        // 2. PlatformBillingController::billingStats: 1 count aggregate query on tenants (instead of 3)
        DB::enableQueryLog();
        DB::flushQueryLog();
        $pbRes = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/v1/platform/billing-stats');
        $pbQueries = DB::getQueryLog();
        DB::disableQueryLog();

        $pbRes->assertOk()->assertJsonPath('success', true);
        $pbTenantCountQueries = array_filter($pbQueries, fn ($q) => str_contains(strtolower($q['query']), 'from `tenants`') && str_contains(strtolower($q['query']), 'count(*)'));
        $this->assertCount(1, $pbTenantCountQueries, 'PlatformBillingController::billingStats should run 1 conditional count query on tenants');
    }

    public function test_notifications_list_eliminates_duplicate_branch_exists_query(): void
    {
        Notification::create([
            'tenant_id'   => $this->tenant->id,
            'branch_id'   => $this->admin->branch_id,
            'target_role' => 'admin',
            'type'        => 'order_created',
            'title'       => 'Đơn mới W2',
            'message'     => 'Test notification W2',
            'severity'    => 'info',
            'is_read'     => false,
        ]);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $res = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/notifications?branch_id={$this->admin->branch_id}");
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.unread_count', 1);

        $branchExistsQueries = array_filter(
            $queries,
            fn ($q) => str_contains(strtolower($q['query']), 'from `branches`') && str_contains(strtolower($q['query']), 'exists')
        );
        $this->assertCount(1, $branchExistsQueries, 'NotificationIsolationService::listForUser should check Branch::exists() only once');
    }
}
