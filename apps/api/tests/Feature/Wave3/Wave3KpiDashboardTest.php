<?php

namespace Tests\Feature\Wave3;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\Part;
use App\Models\Payment;
use App\Models\RepairOrder;
use App\Models\Tenant;
use App\Models\User;
use App\Services\DashboardCacheService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class Wave3KpiDashboardTest extends TestCase
{
    use DatabaseTransactions;

    private string $tz = 'Asia/Ho_Chi_Minh';
    private Tenant $tenant;
    private Branch $branch;
    private User $admin;
    private User $technician;
    private User $cskh;
    private Customer $customer;
    private DeviceModel $device;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        $suffix = uniqid('w3k_');
        $this->tenant = Tenant::create([
            'code'   => $suffix,
            'name'   => 'Store Wave3 KPI ' . $suffix,
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'code'      => 'BR_' . strtoupper(substr($suffix, -6)),
            'name'      => 'Chi nhánh Wave3',
            'address'   => '123 Cầu Giấy, Hà Nội',
            'phone'     => '0901000111',
            'is_active' => true,
        ]);

        $this->admin = (new User())->forceFill([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'name'      => 'Admin Wave3',
            'email'     => "admin_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'admin',
            'is_active' => true,
        ]);
        $this->admin->save();

        $this->technician = (new User())->forceFill([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'name'      => 'KTV Wave3',
            'email'     => "tech_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'technician',
            'is_active' => true,
        ]);
        $this->technician->save();

        $this->cskh = (new User())->forceFill([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'name'      => 'CSKH Wave3',
            'email'     => "cskh_{$suffix}@podscare.test",
            'password'  => bcrypt('password'),
            'role'      => 'cskh',
            'is_active' => true,
        ]);
        $this->cskh->save();

        $this->customer = Customer::create([
            'tenant_id'     => $this->tenant->id,
            'name'          => 'Nguyễn Văn Khách W3',
            'phone'         => '0988' . random_int(100000, 999999),
            'email'         => "khach_{$suffix}@example.com",
            'address'       => '10 Xuân Thủy, Hà Nội',
            'customer_type' => 'vip',
            'source'        => 'facebook',
            'notes'         => 'Khách ưu tiên',
        ]);

        $this->device = DeviceModel::create([
            'tenant_id'  => $this->tenant->id,
            'name'       => 'AirPods Pro 2',
            'model_code' => 'A3047',
            'category'   => 'AirPods',
            'is_active'  => true,
        ]);
    }

    private function createOrder(array $attrs = []): RepairOrder
    {
        $now = Carbon::now($this->tz);

        $defaults = [
            'tenant_id'           => $this->tenant->id,
            'branch_id'           => $this->branch->id,
            'customer_id'         => $this->customer->id,
            'device_model_id'     => $this->device->id,
            'technician_id'       => $this->technician->id,
            'created_by_user_id'  => $this->admin->id,
            'order_code'          => 'W3-' . strtoupper(uniqid()),
            'order_type'          => 'in_store',
            'serial_number'       => 'SN-' . random_int(10000, 99999),
            'issue_description'   => 'Lỗi pin / âm thanh kiểm thử Wave 3',
            'status'              => 'in_repair',
            'total_price'         => 500000,
            'initial_price'       => 500000,
            'warranty_terms_days' => 90,
            'created_at'          => $now,
            'updated_at'          => $now,
        ];

        $merged = array_merge($defaults, $attrs);
        $createdAt = $merged['created_at'];
        $updatedAt = $merged['updated_at'];

        $order = RepairOrder::create($merged);
        DB::table('repair_orders')->where('id', $order->id)->update([
            'created_at' => $createdAt,
            'updated_at' => $updatedAt,
        ]);

        return $order->fresh();
    }

    public function test_dashboard_slim_contract_removes_duplicates_and_caps_actionable_tasks(): void
    {
        $now = Carbon::now($this->tz);
        $oldTime = $now->copy()->subHours(48);

        // 20 đơn quá hạn (in_repair > 24h)
        for ($i = 1; $i <= 20; $i++) {
            $this->createOrder([
                'order_code'  => sprintf('W3-OVD-%02d', $i),
                'status'      => 'in_repair',
                'total_price' => 300000,
                'created_at'  => $oldTime->copy()->subMinutes($i),
                'updated_at'  => $oldTime,
            ]);
        }

        // 18 đơn chờ khách nhận
        for ($i = 1; $i <= 18; $i++) {
            $this->createOrder([
                'order_code'   => sprintf('W3-PKP-%02d', $i),
                'status'       => 'waiting_pickup',
                'total_price'  => 400000,
                'qc_passed_at' => $now->copy()->subMinutes($i),
            ]);
        }

        // 17 linh kiện sắp hết
        for ($i = 1; $i <= 17; $i++) {
            Part::create([
                'tenant_id'        => $this->tenant->id,
                'sku'              => sprintf('W3-SKU-%02d-%s', $i, substr(uniqid(), -4)),
                'name'             => "Linh kiện W3 #{$i}",
                'category'         => 'pin',
                'storage_location' => 'Kệ A1',
                'unit'             => 'cái',
                'cost_price'       => 100000,
                'sell_price'       => 250000,
                'stock_quantity'   => 1,
                'min_stock_alert'  => 5,
            ]);
        }

        // Mặc định actionable_limit = 15
        $res = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}");

        $res->assertOk();
        $data = $res->json('data');

        // Không còn các trường nhân đôi / breakdown nặng trong /kpi/dashboard
        $this->assertArrayNotHasKey('summary', $data);
        $this->assertArrayNotHasKey('monthly_orders_breakdown', $data);
        $this->assertArrayNotHasKey('selected_date_orders_breakdown', $data);

        $tasks = $data['actionable_tasks'];
        $this->assertArrayNotHasKey('pending_quotes', $tasks);
        $this->assertArrayNotHasKey('pending_qc', $tasks);
        $this->assertArrayNotHasKey('ready_pickup', $tasks);

        $this->assertSame(15, $tasks['limit']);
        $this->assertCount(15, $tasks['overdue']);
        $this->assertCount(15, $tasks['waiting_pickup']);
        $this->assertCount(15, $tasks['low_stock_parts']);

        // Counts vẫn phản ánh đầy đủ tổng thực tế trong DB
        $this->assertSame(20, $tasks['counts']['overdue']);
        $this->assertSame(18, $tasks['counts']['waiting_pickup']);
        $this->assertSame(17, $tasks['counts']['low_stock']);

        // Kiểm tra payload slim gọn (< 30 KB dù có 38 đơn + 17 linh kiện)
        $payloadBytes = strlen($res->getContent());
        $this->assertLessThan(30000, $payloadBytes, "Slim /kpi/dashboard payload too large: {$payloadBytes} bytes");

        // Kiểm tra ?actionable_limit=5 và kẹp trần [1, 100]
        $resSmall = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}&actionable_limit=5");
        $resSmall->assertOk();
        $this->assertSame(5, $resSmall->json('data.actionable_tasks.limit'));
        $this->assertCount(5, $resSmall->json('data.actionable_tasks.overdue'));
        $this->assertCount(5, $resSmall->json('data.actionable_tasks.waiting_pickup'));
        $this->assertCount(5, $resSmall->json('data.actionable_tasks.low_stock_parts'));

        $resClampedMax = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}&actionable_limit=999");
        $resClampedMax->assertOk();
        $this->assertSame(100, $resClampedMax->json('data.actionable_tasks.limit'));
        $this->assertCount(20, $resClampedMax->json('data.actionable_tasks.overdue'));
        $this->assertCount(18, $resClampedMax->json('data.actionable_tasks.waiting_pickup'));
        $this->assertCount(17, $resClampedMax->json('data.actionable_tasks.low_stock_parts'));

        $resClampedMin = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}&actionable_limit=0");
        $resClampedMin->assertOk();
        $this->assertSame(1, $resClampedMin->json('data.actionable_tasks.limit'));
        $this->assertCount(1, $resClampedMin->json('data.actionable_tasks.overdue'));
    }

    public function test_orders_breakdown_endpoint_rbac_pagination_filters_sorting_and_summary(): void
    {
        $targetDate = Carbon::parse('2026-10-15 10:00:00', $this->tz);
        $earlierInMonth = Carbon::parse('2026-10-03 09:00:00', $this->tz);

        // 18 đơn trong ngày 2026-10-15:
        // - 5 đơn completed đã thu tiền (1.000.000 mỗi đơn: 600k tiền mặt + 400k CK)
        for ($i = 1; $i <= 5; $i++) {
            $o = $this->createOrder([
                'order_code'     => sprintf('W3-COMP-%02d', $i),
                'status'         => 'completed',
                'total_price'    => 1000000,
                'handed_over_at' => $targetDate->copy()->addMinutes($i),
                'created_at'     => $targetDate->copy()->addMinutes($i),
            ]);
            Payment::create([
                'tenant_id'           => $this->tenant->id,
                'branch_id'           => $this->branch->id,
                'repair_order_id'     => $o->id,
                'payment_code'        => 'PAY-CASH-' . $i . '-' . substr(uniqid(), -4),
                'amount'              => 600000,
                'payment_method'      => 'cash',
                'status'              => 'paid',
                'paid_at'             => $targetDate->copy()->addMinutes($i),
                'received_by_user_id' => $this->admin->id,
            ]);
            Payment::create([
                'tenant_id'           => $this->tenant->id,
                'branch_id'           => $this->branch->id,
                'repair_order_id'     => $o->id,
                'payment_code'        => 'PAY-TRF-' . $i . '-' . substr(uniqid(), -4),
                'amount'              => 400000,
                'payment_method'      => 'bank_transfer',
                'status'              => 'paid',
                'paid_at'             => $targetDate->copy()->addMinutes($i),
                'received_by_user_id' => $this->admin->id,
            ]);
        }

        // - 7 đơn chờ khách nhận chưa thu (400.000 mỗi đơn)
        for ($i = 1; $i <= 7; $i++) {
            $this->createOrder([
                'order_code'  => sprintf('W3-READY-%02d', $i),
                'status'      => 'waiting_pickup',
                'total_price' => 400000,
                'created_at'  => $targetDate->copy()->addMinutes(20 + $i),
            ]);
        }

        // - 6 đơn trong xưởng (300.000 mỗi đơn)
        for ($i = 1; $i <= 6; $i++) {
            $this->createOrder([
                'order_code'  => sprintf('W3-WORK-%02d', $i),
                'status'      => 'in_repair',
                'total_price' => 300000,
                'created_at'  => $targetDate->copy()->addMinutes(40 + $i),
            ]);
        }

        // - 2 đơn đầu tháng (2026-10-03) -> chỉ có trong period=month
        for ($i = 1; $i <= 2; $i++) {
            $this->createOrder([
                'order_code'  => sprintf('W3-MONTH-%02d', $i),
                'status'      => 'waiting_pickup',
                'total_price' => 250000,
                'created_at'  => $earlierInMonth->copy()->addMinutes($i),
            ]);
        }

        // 1. RBAC: Technician & CSKH bị chặn 403
        $this->actingAs($this->technician, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15")
            ->assertStatus(403);

        $this->actingAs($this->cskh, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15")
            ->assertStatus(403);

        // 2. Mặc định per_page=15 cho period=day (tổng 18 đơn)
        $dayRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=day");
        $dayRes->assertOk();
        $dayPayload = $dayRes->json('data');

        $this->assertSame(15, $dayPayload['per_page']);
        $this->assertSame(18, $dayPayload['total']);
        $this->assertSame(2, $dayPayload['last_page']);
        $this->assertCount(15, $dayPayload['data']);

        // Kiểm tra summary khớp 1-1:
        // Total = 5*1.000.000 + 7*400.000 + 6*300.000 = 9.600.000
        // Collected = 5.000.000 (cash 3.000.000 + transfer 2.000.000)
        // Uncollected = 4.600.000 (ready 2.800.000 + workshop 1.800.000)
        $summary = $dayPayload['summary'];
        $this->assertSame('day', $summary['period']);
        $this->assertSame('2026-10-15', $summary['from_date']);
        $this->assertSame('2026-10-15', $summary['to_date']);
        $this->assertEquals(9600000.0, (float) $summary['total_revenue']);
        $this->assertEquals(5000000.0, (float) $summary['collected_amount']);
        $this->assertEquals(4600000.0, (float) $summary['uncollected_amount']);
        $this->assertEquals(3000000.0, (float) $summary['cash_amount']);
        $this->assertEquals(2000000.0, (float) $summary['transfer_amount']);
        $this->assertSame(18, $summary['orders_count']);
        $this->assertSame(5, $summary['completed_orders_count']);
        $this->assertSame(13, $summary['uncollected_orders_count']);
        $this->assertSame(7, $summary['ready_for_pickup_orders_count']);
        $this->assertSame(6, $summary['in_workshop_orders_count']);

        // Kiểm tra item đủ các trường Excel export
        $firstItem = $dayPayload['data'][0];
        foreach ([
            'id', 'order_code', 'customer_name', 'customer_phone', 'customer_email',
            'customer_address', 'customer_type', 'customer_source', 'customer_notes',
            'device_name', 'device_category', 'model_code', 'serial_number',
            'issue_description', 'additional_services', 'technician_name', 'branch_name',
            'status', 'total_price', 'collected_amount', 'cash_amount', 'transfer_amount',
            'uncollected_amount', 'created_at',
        ] as $field) {
            $this->assertArrayHasKey($field, $firstItem);
        }

        // 3. Kẹp per_page=500 -> 100; opt-in per_page=all -> trần 1000 (period=month trả đủ 20 đơn)
        $clampedRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=month&per_page=500");
        $clampedRes->assertOk();
        $this->assertSame(100, $clampedRes->json('data.per_page'));
        $this->assertSame(20, $clampedRes->json('data.total'));

        $allRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=month&per_page=all");
        $allRes->assertOk();
        $this->assertSame(1000, $allRes->json('data.per_page'));
        $this->assertCount(20, $allRes->json('data.data'));

        // 4. Bucket filter, search q, và sort_by
        $collectedRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=day&bucket=collected");
        $collectedRes->assertOk();
        $this->assertSame(5, $collectedRes->json('data.total'));

        $uncollectedRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=day&bucket=uncollected");
        $uncollectedRes->assertOk();
        $this->assertSame(13, $uncollectedRes->json('data.total'));

        $searchRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=day&q=W3-READY-03");
        $searchRes->assertOk();
        $this->assertSame(1, $searchRes->json('data.total'));
        $this->assertSame('W3-READY-03', $searchRes->json('data.data.0.order_code'));

        $sortDescRes = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/orders-breakdown?branch_id={$this->branch->id}&date=2026-10-15&period=day&sort_by=total&sort_dir=desc");
        $sortDescRes->assertOk();
        $this->assertEquals(1000000.0, (float) $sortDescRes->json('data.data.0.total_price'));
    }

    public function test_kpi_dashboard_and_staff_caching_rbac_isolation_fresh_bypass_and_auto_invalidation(): void
    {
        $this->createOrder([
            'order_code'  => 'W3-CACHE-01',
            'status'      => 'in_repair',
            'total_price' => 500000,
        ]);

        // 1. Lần 1 (cold miss) nạp cache cho Admin
        $res1 = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}");
        $res1->assertOk();
        $this->assertSame(1, $res1->json('data.active_orders'));
        $this->assertArrayHasKey('monthly_total_revenue', $res1->json('data'));

        // 2. Lần 2 (cache hit) -> 0 truy vấn SQL tới repair_orders
        DB::enableQueryLog();
        DB::flushQueryLog();
        $res2 = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}");
        $hitQueries = DB::getQueryLog();
        DB::disableQueryLog();

        $res2->assertOk();
        $this->assertSame($res1->json('data'), $res2->json('data'));
        $orderQueriesOnHit = array_filter($hitQueries, fn ($q) => str_contains(strtolower($q['query']), 'repair_orders'));
        $this->assertCount(0, $orderQueriesOnHit, 'Cache hit trên /kpi/dashboard không được query bảng repair_orders.');

        // 3. Cách ly RBAC trong cache: Technician cùng tenant/branch KHÔNG bao giờ nhận payload tài chính của Admin
        $techRes = $this->actingAs($this->technician, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}");
        $techRes->assertOk();
        $this->assertArrayNotHasKey('monthly_total_revenue', $techRes->json('data'));
        $this->assertArrayNotHasKey('selected_date_total_revenue', $techRes->json('data'));

        // 4. Auto-invalidation khi tạo RepairOrder mới -> version tăng & Admin thấy ngay active_orders = 2
        $verBefore = DashboardCacheService::version('kpi', $this->tenant->id);
        $this->createOrder([
            'order_code'  => 'W3-CACHE-02',
            'status'      => 'in_repair',
            'total_price' => 700000,
        ]);
        $verAfter = DashboardCacheService::version('kpi', $this->tenant->id);
        $this->assertGreaterThan($verBefore, $verAfter);

        $resAfterCreate = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}");
        $resAfterCreate->assertOk();
        $this->assertSame(2, $resAfterCreate->json('data.active_orders'));

        // 5. Bypass cache bằng ?fresh=1 phải chạy lại SQL
        DB::enableQueryLog();
        DB::flushQueryLog();
        $resFresh = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/dashboard?branch_id={$this->branch->id}&fresh=1");
        $freshQueries = DB::getQueryLog();
        DB::disableQueryLog();

        $resFresh->assertOk();
        $orderQueriesOnFresh = array_filter($freshQueries, fn ($q) => str_contains(strtolower($q['query']), 'repair_orders'));
        $this->assertGreaterThan(0, count($orderQueriesOnFresh));

        // 6. /kpi/staff cache hit + tách khóa RBAC (admin thấy revenue_generated, tech bị ẩn null)
        $staffAdmin1 = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/staff?branch_id={$this->branch->id}");
        $staffAdmin1->assertOk();

        DB::enableQueryLog();
        DB::flushQueryLog();
        $staffAdmin2 = $this->actingAs($this->admin, 'sanctum')
            ->getJson("/api/v1/kpi/staff?branch_id={$this->branch->id}");
        $staffHitQueries = DB::getQueryLog();
        DB::disableQueryLog();

        $staffAdmin2->assertOk();
        $this->assertSame($staffAdmin1->json('data'), $staffAdmin2->json('data'));
        $staffOrderQueries = array_filter($staffHitQueries, fn ($q) => str_contains(strtolower($q['query']), 'repair_orders'));
        $this->assertCount(0, $staffOrderQueries, 'Cache hit trên /kpi/staff không được query bảng repair_orders.');

        $staffTech = $this->actingAs($this->technician, 'sanctum')
            ->getJson("/api/v1/kpi/staff?branch_id={$this->branch->id}");
        $staffTech->assertOk();
        $firstTechRow = $staffTech->json('data.technicians.0');
        $this->assertNotNull($firstTechRow);
        $this->assertNull($firstTechRow['revenue_generated']);
    }
}
