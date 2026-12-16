<?php

namespace Tests\Feature;

use App\Events\OrderOperationalEvent;
use App\Jobs\SendDiscordTenantRegistrationJob;
use App\Mail\TenantWelcomeMail;
use App\Models\CommonIssue;
use App\Models\DeviceModel;
use App\Models\Part;
use App\Models\SubscriptionPlan;
use App\Models\SystemSetting;
use App\Models\Tenant;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class Stage0ABackendQuickWinsTest extends TestCase
{
    use DatabaseTransactions;

    public function test_common_issues_uses_narrowed_tenant_scoped_part_query_by_needed_skus(): void
    {
        $tenantA = Tenant::create([
            'code'   => 's0a-t-a-' . uniqid(),
            'name'   => 'Tenant A Stage 0A',
            'status' => 'active',
            'plan'   => 'pro',
        ]);
        $tenantB = Tenant::create([
            'code'   => 's0a-t-b-' . uniqid(),
            'name'   => 'Tenant B Stage 0A',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $userA = User::forceCreate([
            'tenant_id' => $tenantA->id,
            'name'      => 'Admin A',
            'email'     => 's0a_admin_a_' . uniqid() . '@fixo.test',
            'phone'     => '0901' . rand(100000, 999999),
            'password'  => Hash::make('password123'),
            'role'      => 'admin',
            'is_active' => true,
        ]);

        $device = DeviceModel::create([
            'tenant_id'  => $tenantA->id,
            'name'       => 'AirPods 2 Stage0A ' . uniqid(),
            'category'   => 'AirPods',
            'model_code' => 'AP2-S0A-' . uniqid(),
            'is_active'  => true,
        ]);

        CommonIssue::create([
            'device_model_id' => $device->id,
            'category'        => 'AirPods',
            'issue_name'      => 'Thay pin Tai Trái (L) Stage0A',
            'solution'        => 'Thay cell pin mới',
            'estimated_time'  => '30 phút',
            'order_index'     => 1,
            'is_active'       => true,
        ]);

        // Tạo linh kiện thuộc Tenant A và Tenant B cùng SKU BAT-AP2-L và 1 SKU không liên quan
        $partA = Part::withoutGlobalScopes()->create([
            'tenant_id'        => $tenantA->id,
            'sku'              => 'BAT-AP2-L',
            'name'             => 'Pin AP2 L Tenant A',
            'category'         => 'AirPods',
            'unit'             => 'viên',
            'cost_price'       => 50000,
            'selling_price'    => 150000,
            'stock_quantity'   => 17,
            'min_stock'        => 2,
            'storage_location' => 'Kệ A1',
        ]);

        Part::withoutGlobalScopes()->create([
            'tenant_id'        => $tenantB->id,
            'sku'              => 'BAT-AP2-L',
            'name'             => 'Pin AP2 L Tenant B',
            'category'         => 'AirPods',
            'unit'             => 'viên',
            'cost_price'       => 50000,
            'selling_price'    => 150000,
            'stock_quantity'   => 99,
            'min_stock'        => 2,
            'storage_location' => 'Kệ B1',
        ]);

        $token = $userA->createToken('s0a-test')->plainTextToken;
        auth()->forgetGuards();

        DB::enableQueryLog();
        DB::flushQueryLog();

        $res = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/v1/services/common-issues?device_model_id=' . $device->id);

        $partQueries = collect(DB::getQueryLog())
            ->filter(fn (array $q) => str_contains(strtolower($q['query']), 'from `parts`') || str_contains(strtolower($q['query']), 'from "parts"'))
            ->values();

        DB::disableQueryLog();

        $res->assertOk()->assertJsonPath('success', true);
        $this->assertCount(1, $partQueries, 'Chỉ được phép chạy 1 truy vấn parts thu hẹp theo SKU cần dùng.');

        $sql = strtolower($partQueries[0]['query']);
        $this->assertStringContainsString('`id`, `sku`, `stock_quantity`', $sql);
        $this->assertStringContainsString('`sku` in', $sql);
        $this->assertStringContainsString('tenant_id', $sql);

        $linked = $res->json('data.0.linked_parts.0');
        $this->assertSame('BAT-AP2-L', $linked['part_sku']);
        $this->assertSame($partA->id, $linked['part_id']);
        $this->assertSame(17, $linked['stock_quantity']);
    }

    public function test_quota_service_skips_lock_for_update_on_unlimited_plans_and_caches_plan_cross_request(): void
    {
        $proPlan = SubscriptionPlan::updateOrCreate(
            ['id' => 'pro'],
            [
                'code'                 => 'pro',
                'name'                 => 'Gói Chuyên nghiệp',
                'price'                => 599000,
                'price_monthly'        => 599000,
                'price_yearly'         => 6589000,
                'billing_cycle'        => 'monthly',
                'max_branches'         => null,
                'max_users'            => null,
                'max_orders_per_month' => null,
                'is_active'            => true,
                'sort_order'           => 3,
            ]
        );

        SubscriptionPlan::updateOrCreate(
            ['id' => 'trial'],
            [
                'code'                 => 'trial',
                'name'                 => 'Dùng thử miễn phí',
                'price'                => 0,
                'price_monthly'        => 0,
                'price_yearly'         => 0,
                'billing_cycle'        => 'monthly',
                'max_branches'         => 1,
                'max_users'            => 2,
                'max_orders_per_month' => 50,
                'is_active'            => true,
                'sort_order'           => 1,
            ]
        );

        $proTenant = Tenant::create([
            'code'            => 's0a-pro-' . uniqid(),
            'name'            => 'Pro Tenant',
            'status'          => 'active',
            'plan'            => 'pro',
            'current_plan_id' => 'pro',
            'expires_at'      => now()->addYear(),
        ]);

        $trialTenant = Tenant::create([
            'code'            => 's0a-trial-' . uniqid(),
            'name'            => 'Trial Tenant',
            'status'          => 'active',
            'plan'            => 'trial',
            'current_plan_id' => 'trial',
            'expires_at'      => now()->addYear(),
        ]);

        QuotaService::clearCache();
        $quotaService = app(QuotaService::class);

        // 1. Gói Pro (unlimited): bỏ qua hoàn toàn lockForUpdate() ngay cả khi đang trong DB::transaction()
        DB::enableQueryLog();
        DB::flushQueryLog();
        DB::transaction(function () use ($quotaService, $proTenant) {
            $this->assertTrue($quotaService->canCreateOrder($proTenant));
            $this->assertTrue($quotaService->canCreateBranch($proTenant));
            $this->assertTrue($quotaService->canCreateUser($proTenant));
        });

        $proLockQueries = collect(DB::getQueryLog())
            ->filter(fn (array $q) => str_contains(strtolower($q['query']), 'for update'))
            ->all();
        $this->assertCount(0, $proLockQueries, 'Gói không giới hạn tuyệt đối không được gọi SELECT ... FOR UPDATE.');

        // 2. Cross-request cache: xóa bộ nhớ đệm in-memory, gọi resolvePlan() lại phải trúng Cache với 0 truy vấn DB
        QuotaService::clearMemoryCache();
        DB::flushQueryLog();
        $cachedProPlan = $quotaService->resolvePlan($proTenant);
        $this->assertSame('pro', $cachedProPlan->id);
        $this->assertCount(0, DB::getQueryLog(), 'QuotaService::resolvePlan() phải đọc từ cross-request Cache.');

        // 3. Khi cập nhật SubscriptionPlan -> cache tự động invalidate
        $proPlan->update(['name' => 'Gói Pro Updated']);
        QuotaService::clearMemoryCache();
        $refreshedPlan = $quotaService->resolvePlan($proTenant);
        $this->assertSame('Gói Pro Updated', $refreshedPlan->name);

        // 4. Gói Trial (có giới hạn): vẫn giữ nguyên lockForUpdate() trong transaction để chống TOCTOU
        DB::flushQueryLog();
        DB::transaction(function () use ($quotaService, $trialTenant) {
            $this->assertTrue($quotaService->canCreateOrder($trialTenant));
        });
        $trialLockQueries = collect(DB::getQueryLog())
            ->filter(fn (array $q) => str_contains(strtolower($q['query']), 'for update'))
            ->all();
        $this->assertCount(1, $trialLockQueries, 'Gói có giới hạn phải giữ nguyên lockForUpdate() trong transaction.');

        DB::disableQueryLog();
    }

    public function test_system_setting_uses_cross_request_cache_and_forgets_on_set(): void
    {
        $key = 'stage0a_cache_test_' . uniqid();
        SystemSetting::clearCache($key);
        SystemSetting::set($key, 'alpha');

        // Xóa L1 static memory, lần get tiếp theo phải đọc DB (vì set() đã forget cross-request key), sau đó lưu L2 Cache
        SystemSetting::clearMemoryCache();
        $this->assertSame('alpha', SystemSetting::get($key));

        // Xóa L1 static memory lần nữa -> phải trúng L2 cross-request Cache với 0 query DB
        SystemSetting::clearMemoryCache();
        DB::enableQueryLog();
        DB::flushQueryLog();
        $this->assertSame('alpha', SystemSetting::get($key));
        $this->assertCount(0, DB::getQueryLog());
        DB::disableQueryLog();

        // Khi gọi set(), cross-request Cache bị forget để mọi worker đọc giá trị mới
        SystemSetting::set($key, 'beta');
        $this->assertNull(Cache::get("system_setting:{$key}"));
        SystemSetting::clearMemoryCache();
        $this->assertSame('beta', SystemSetting::get($key));
    }

    public function test_broadcast_config_and_async_registration_side_effects(): void
    {
        $clientOptions = config('broadcasting.connections.reverb.client_options');
        $this->assertSame(1.5, $clientOptions['connect_timeout'] ?? null);
        $this->assertSame(3, $clientOptions['timeout'] ?? null);

        $event = new OrderOperationalEvent(1, 1, 'FX-1', 'T', 'M');
        $this->assertInstanceOf(ShouldBroadcast::class, $event);
        $this->assertNotInstanceOf(ShouldBroadcastNow::class, $event);
        $this->assertSame('broadcast', $event->broadcastQueue);

        Mail::fake();
        Queue::fake();
        Http::fake();

        $storeCode = 's0a-async-' . uniqid();
        $res = $this->postJson('/api/v1/tenants/register', [
            'store_code' => $storeCode,
            'store_name' => 'Tiệm Async Stage 0A',
            'owner_name' => 'Chủ Tiệm Async',
            'phone'      => '0989' . rand(100000, 999999),
            'email'      => "async_{$storeCode}@gmail.com",
            'password'   => 'password123',
            'plan'       => 'pro',
        ]);

        $res->assertStatus(201);
        Mail::assertQueued(TenantWelcomeMail::class);
        Queue::assertPushed(SendDiscordTenantRegistrationJob::class);
    }
}
