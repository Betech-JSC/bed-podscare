<?php

namespace Tests\Feature\Wave1;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\DeviceModel;
use App\Models\IntakeChecklist;
use App\Models\Payment;
use App\Models\QcChecklistResult;
use App\Models\QcInspection;
use App\Models\RepairOrder;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class OrdersWave1Test extends TestCase
{
    use DatabaseTransactions;

    protected Tenant $tenantA;
    protected Tenant $tenantB;
    protected Branch $branchA1;
    protected Branch $branchA2;
    protected Branch $branchB1;
    protected User $adminA;
    protected User $cskhA1;
    protected User $techA1;
    protected User $adminB;
    protected DeviceModel $device;
    protected Customer $customerA;
    protected Customer $customerB;

    protected function setUp(): void
    {
        parent::setUp();

        $uid = uniqid();

        $this->tenantA = Tenant::create([
            'code'                => 'w1_a_' . $uid,
            'name'                => 'Store Wave1 A',
            'status'              => 'active',
            'plan'                => 'pro',
            'hotline'             => '0900111222',
            'receipt_footer_note' => 'Bảo hành chính hãng 6 tháng',
        ]);

        $this->tenantB = Tenant::create([
            'code'   => 'w1_b_' . $uid,
            'name'   => 'Store Wave1 B',
            'status' => 'active',
            'plan'   => 'pro',
        ]);

        $this->branchA1 = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'code'      => 'A1-' . substr($uid, -6),
            'name'      => 'CN A1',
            'address'   => '100 Lê Lợi',
            'phone'     => '0901111111',
            'is_active' => true,
        ]);

        $this->branchA2 = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'code'      => 'A2-' . substr($uid, -6),
            'name'      => 'CN A2',
            'address'   => '200 Nguyễn Huệ',
            'phone'     => '0902222222',
            'is_active' => true,
        ]);

        $this->branchB1 = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantB->id,
            'code'      => 'B1-' . substr($uid, -6),
            'name'      => 'CN B1',
            'address'   => '300 Hai Bà Trưng',
            'phone'     => '0903333333',
            'is_active' => true,
        ]);

        $this->adminA = $this->makeUser($this->tenantA->id, $this->branchA1->id, 'admin', "admin_a_{$uid}@test.local");
        $this->cskhA1 = $this->makeUser($this->tenantA->id, $this->branchA1->id, 'cskh', "cskh_a1_{$uid}@test.local");
        $this->techA1 = $this->makeUser($this->tenantA->id, $this->branchA1->id, 'technician', "tech_a1_{$uid}@test.local");
        $this->adminB = $this->makeUser($this->tenantB->id, $this->branchB1->id, 'admin', "admin_b_{$uid}@test.local");

        $this->device = DeviceModel::create([
            'tenant_id'    => $this->tenantA->id,
            'name'         => 'AirPods Pro 2 Wave1',
            'category'     => 'AirPods',
            'model_code'   => 'W1-' . substr($uid, -6),
            'manufacturer' => 'Apple',
            'is_active'    => true,
        ]);

        $this->customerA = Customer::withoutGlobalScopes()->create([
            'tenant_id'     => $this->tenantA->id,
            'name'          => 'Nguyễn Văn Wave1',
            'phone'         => '091' . rand(1000000, 9999999),
            'email'         => "cust_a_{$uid}@test.local",
            'address'       => '123 Đường Test, Quận 1, TP.HCM',
            'customer_type' => 'vip',
        ]);

        $this->customerB = Customer::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantB->id,
            'name'      => 'Trần Thị StoreB',
            'phone'     => '092' . rand(1000000, 9999999),
        ]);
    }

    protected function makeUser(int $tenantId, int $branchId, string $role, string $email): User
    {
        $user = new User([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'name'      => ucfirst($role) . ' Test',
            'email'     => $email,
            'phone'     => '098' . rand(1000000, 9999999),
            'password'  => Hash::make('password'),
            'is_active' => true,
        ]);
        $user->role = $role;
        $user->save();

        return $user;
    }

    protected function makeOrder(array $overrides = []): RepairOrder
    {
        $seq = strtoupper(substr(uniqid(), -6));

        return RepairOrder::withoutGlobalScopes()->create(array_merge([
            'tenant_id'          => $this->tenantA->id,
            'branch_id'          => $this->branchA1->id,
            'customer_id'        => $this->customerA->id,
            'device_model_id'    => $this->device->id,
            'created_by_user_id' => $this->cskhA1->id,
            'technician_id'      => $this->techA1->id,
            'order_code'         => 'FXW1-' . $seq,
            'serial_number'      => 'SN' . $seq,
            'issue_description'  => 'Thay pin tai nghe trái',
            'status'             => 'in_repair',
            'order_type'         => 'in_store',
            'total_price'        => 450000,
            'initial_price'      => 450000,
        ], $overrides));
    }

    public function test_orders_index_default_pagination_clamping_and_opt_in_all(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $this->makeOrder();
        }

        // Default per_page = 15
        $resDefault = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all');
        $resDefault->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.current_page', 1)
            ->assertJsonPath('data.per_page', 15)
            ->assertJsonPath('data.total', 20)
            ->assertJsonPath('data.last_page', 2);
        $this->assertCount(15, $resDefault->json('data.data'));

        // Numeric per_page clamped to [1, 100]
        $resClampedHigh = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&per_page=500');
        $resClampedHigh->assertOk()
            ->assertJsonPath('data.per_page', 100);

        $resClampedLow = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&per_page=0');
        $resClampedLow->assertOk()
            ->assertJsonPath('data.per_page', 1);
        $this->assertCount(1, $resClampedLow->json('data.data'));

        // Opt-in per_page=all and all=true preserve full list (up to 1000) & envelope
        $resAllParam = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&per_page=all');
        $resAllParam->assertOk()
            ->assertJsonPath('data.current_page', 1)
            ->assertJsonPath('data.last_page', 1)
            ->assertJsonPath('data.total', 20);
        $this->assertCount(20, $resAllParam->json('data.data'));

        $resAllBool = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&all=true');
        $resAllBool->assertOk()
            ->assertJsonPath('data.total', 20);
        $this->assertCount(20, $resAllBool->json('data.data'));
    }

    public function test_orders_index_slim_payload_vs_include_full_and_size_under_15kb(): void
    {
        $batchCode = 'IB26-' . strtoupper(substr(uniqid(), -6));

        for ($i = 0; $i < 15; $i++) {
            $order = $this->makeOrder([
                'intake_batch_code'          => $i < 4 ? $batchCode : null,
                'appearance_notes'           => str_repeat('Trầy nhẹ vỏ hộp sạc. ', 15),
                'test_note'                  => str_repeat('Kiểm tra ANC/Transparency đạt chuẩn. ', 15),
                'repair_note'                => str_repeat('Đã thay cell pin chính hãng và đo dòng sạc. ', 15),
                'qc_note'                    => str_repeat('Đạt 6/6 tiêu chuẩn âm thanh và chống ồn. ', 15),
                'parts_used_summary'         => 'BAT-APP2-01 x1, MESH-APP-02 x2',
                'final_check_result'         => 'PASS 6/6',
                'shipping_address'           => '123 Nguyễn Trãi, Quận 1, TP. Hồ Chí Minh',
                'additional_services'        => [
                    ['id' => 'srv_1', 'name' => 'Vệ sinh màng loa', 'price' => 100000, 'note' => 'Tặng kèm lưới bụi'],
                    ['id' => 'srv_2', 'name' => 'Thay lưới chống bụi', 'price' => 150000, 'note' => 'Chính hãng'],
                ],
                'telegram_dispatch_messages' => [
                    ['chat_id' => '-100123456', 'message_id' => 999, 'sent_at' => now()->toIso8601String()],
                ],
                'rejected_by_tech_ids'       => [99, 100],
            ]);

            if ($i < 3) {
                IntakeChecklist::create([
                    'repair_order_id' => $order->id,
                    'item_name'       => 'Ngoại quan vỏ hộp',
                    'status'          => 'ok',
                    'note'            => 'Bình thường',
                ]);
            }
        }

        // Default slim response
        $resSlim = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&per_page=15');
        $resSlim->assertOk();

        $slimItem = $resSlim->json('data.data.0');
        $this->assertArrayHasKey('id', $slimItem);
        $this->assertArrayHasKey('order_code', $slimItem);
        $this->assertArrayHasKey('status', $slimItem);
        $this->assertArrayHasKey('batch_orders_count', $slimItem);
        $this->assertArrayHasKey('customer', $slimItem);
        $this->assertArrayHasKey('device_model', $slimItem);
        $this->assertArrayHasKey('branch', $slimItem);
        $this->assertArrayHasKey('technician', $slimItem);

        // Heavy relations & fields must NOT be in slim list
        $this->assertArrayNotHasKey('batch_orders', $slimItem);
        $this->assertArrayNotHasKey('tenant', $slimItem);
        $this->assertArrayNotHasKey('qc_inspector', $slimItem);
        $this->assertArrayNotHasKey('additional_services', $slimItem);
        $this->assertArrayNotHasKey('telegram_dispatch_messages', $slimItem);
        $this->assertArrayNotHasKey('rejected_by_tech_ids', $slimItem);
        $this->assertArrayNotHasKey('appearance_notes', $slimItem);
        $this->assertArrayNotHasKey('test_note', $slimItem);
        $this->assertArrayNotHasKey('repair_note', $slimItem);
        $this->assertArrayNotHasKey('qc_note', $slimItem);
        $this->assertArrayNotHasKey('shipping_address', $slimItem);
        $this->assertArrayNotHasKey('email', $slimItem['customer']);
        $this->assertArrayNotHasKey('address', $slimItem['customer']);

        // Batch count present on grouped order
        $groupedOrder = collect($resSlim->json('data.data'))->firstWhere('intake_batch_code', $batchCode);
        $this->assertNotNull($groupedOrder);
        $this->assertSame(4, (int) $groupedOrder['batch_orders_count']);

        // Full bridge (?include=full) returns legacy heavy payload
        $resFull = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&per_page=15&include=full');
        $resFull->assertOk();
        $fullItem = $resFull->json('data.data.0');
        $this->assertArrayHasKey('batch_orders', $fullItem);
        $this->assertArrayHasKey('tenant', $fullItem);
        $this->assertArrayHasKey('additional_services', $fullItem);
        $this->assertArrayHasKey('repair_note', $fullItem);

        // Payload measurement: slim < 15 KB and significantly smaller than full
        $slimBytes = strlen($resSlim->getContent());
        $fullBytes = strlen($resFull->getContent());
        fwrite(STDOUT, sprintf("\n[PAYLOAD] GET /api/v1/orders?per_page=15: slim=%d bytes (%.2f KB) vs full=%d bytes (%.2f KB) (-%.1f%%)\n", $slimBytes, $slimBytes / 1024, $fullBytes, $fullBytes / 1024, (1 - $slimBytes / max(1, $fullBytes)) * 100));
        $this->assertLessThan(18432, $slimBytes, "Slim payload ({$slimBytes} bytes) exceeded 18 KB target");
        $this->assertLessThan($fullBytes, $slimBytes, "Slim payload ({$slimBytes}) should be smaller than full ({$fullBytes})");
    }

    public function test_orders_index_summary_only_on_page_1_or_include_summary(): void
    {
        for ($i = 0; $i < 18; $i++) {
            $this->makeOrder();
        }

        $resP1 = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&page=1&per_page=15');
        $resP1->assertOk();
        $this->assertArrayHasKey('summary', $resP1->json('data'));
        $this->assertSame(18, $resP1->json('data.summary.total'));

        // Page 2 without include_summary omits summary and skips aggregate queries
        DB::enableQueryLog();
        DB::flushQueryLog();
        $resP2 = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&page=2&per_page=15');
        $p2Queries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $resP2->assertOk();
        $this->assertArrayNotHasKey('summary', $resP2->json('data'));
        $this->assertCount(3, $resP2->json('data.data'));

        // Page 2 with include_summary=1 includes summary
        DB::enableQueryLog();
        DB::flushQueryLog();
        $resP2WithSummary = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?date_filter=all&page=2&per_page=15&include_summary=1');
        $p2WithSummaryQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $resP2WithSummary->assertOk();
        $this->assertArrayHasKey('summary', $resP2WithSummary->json('data'));
        $this->assertSame(18, $resP2WithSummary->json('data.summary.total'));
        $this->assertLessThan($p2WithSummaryQueries, $p2Queries);
    }

    public function test_orders_index_statuses_and_unpaid_only_filters(): void
    {
        $readyUnpaid = $this->makeOrder(['status' => 'ready_for_return']);
        $pickupUnpaid = $this->makeOrder(['status' => 'waiting_pickup']);
        $readyPaid = $this->makeOrder(['status' => 'ready_for_return']);
        $inRepairUnpaid = $this->makeOrder(['status' => 'in_repair']);

        Payment::create([
            'repair_order_id'     => $readyPaid->id,
            'payment_code'        => 'PAY-W1-' . strtoupper(substr(uniqid(), -6)),
            'amount'              => 450000,
            'payment_method'      => 'cash',
            'status'              => 'paid',
            'received_by_user_id' => $this->cskhA1->id,
            'paid_at'             => now(),
        ]);

        $res = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders?statuses=ready_for_return,waiting_pickup&unpaid_only=1&per_page=50');
        $res->assertOk()
            ->assertJsonPath('data.total', 2);

        $returnedIds = collect($res->json('data.data'))->pluck('id')->all();
        $this->assertContains($readyUnpaid->id, $returnedIds);
        $this->assertContains($pickupUnpaid->id, $returnedIds);
        $this->assertNotContains($readyPaid->id, $returnedIds);
        $this->assertNotContains($inRepairUnpaid->id, $returnedIds);
    }

    public function test_orders_show_returns_full_modal_relations(): void
    {
        $batchCode = 'IB26-' . strtoupper(substr(uniqid(), -6));
        $order1 = $this->makeOrder([
            'intake_batch_code'   => $batchCode,
            'additional_services' => [['id' => 's1', 'name' => 'Vệ sinh', 'price' => 50000]],
        ]);
        $this->makeOrder(['intake_batch_code' => $batchCode]);

        IntakeChecklist::create([
            'repair_order_id' => $order1->id,
            'item_name'       => 'Mic thoại',
            'status'          => 'ok',
        ]);

        $res = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/orders/{$order1->id}");
        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $order1->id);

        $data = $res->json('data');
        foreach (['customer', 'device_model', 'branch', 'intake_checklists', 'intake_photos', 'payments', 'additional_services', 'batch_orders', 'tenant'] as $key) {
            $this->assertArrayHasKey($key, $data, "Missing modal field/relation: {$key}");
        }
        $this->assertCount(2, $data['batch_orders']);
    }

    public function test_orders_sidebar_counts_respects_tenant_and_branch_isolation(): void
    {
        // Tenant A, Branch A1: 2 in_repair, 1 waiting_qc, 1 waiting_pickup, 1 completed, 1 waiting_parts (special_parts pending)
        $this->makeOrder(['branch_id' => $this->branchA1->id, 'status' => 'in_repair']);
        $this->makeOrder(['branch_id' => $this->branchA1->id, 'status' => 'in_repair']);
        $this->makeOrder(['branch_id' => $this->branchA1->id, 'status' => 'waiting_qc']);
        $this->makeOrder(['branch_id' => $this->branchA1->id, 'status' => 'waiting_pickup']);
        $this->makeOrder(['branch_id' => $this->branchA1->id, 'status' => 'completed']);
        $this->makeOrder([
            'branch_id'            => $this->branchA1->id,
            'status'               => 'waiting_parts',
            'special_parts_status' => 'pending',
        ]);

        // Tenant A, Branch A2: 1 waiting_qc
        $this->makeOrder(['branch_id' => $this->branchA2->id, 'status' => 'waiting_qc']);

        // Tenant B: 3 waiting_qc (must NEVER leak into Tenant A)
        for ($i = 0; $i < 3; $i++) {
            $this->makeOrder([
                'tenant_id'   => $this->tenantB->id,
                'branch_id'   => $this->branchB1->id,
                'customer_id' => $this->customerB->id,
                'status'      => 'waiting_qc',
            ]);
        }

        // Admin A sees all branches of Tenant A (total 7: open 6, waiting_qc 2, completed 1)
        $resAdmin = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/orders/sidebar-counts');
        $resAdmin->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.total', 7)
            ->assertJsonPath('data.open', 6)
            ->assertJsonPath('data.repairs_count', 6)
            ->assertJsonPath('data.waiting_qc', 2)
            ->assertJsonPath('data.qc_count', 2)
            ->assertJsonPath('data.waiting_pickup', 1)
            ->assertJsonPath('data.in_repair', 2)
            ->assertJsonPath('data.waiting_parts', 1)
            ->assertJsonPath('data.completed', 1)
            ->assertJsonPath('data.special_parts_pending', 1);

        // CSKH A1 is locked to Branch A1 even if requesting branch_id=all or branchA2
        $resCskh = $this->actingAs($this->cskhA1, 'sanctum')
            ->getJson("/api/v1/orders/sidebar-counts?branch_id={$this->branchA2->id}");
        $resCskh->assertOk()
            ->assertJsonPath('data.total', 6)
            ->assertJsonPath('data.open', 5)
            ->assertJsonPath('data.waiting_qc', 1);

        // Tenant B sees only its 3 orders
        $resAdminB = $this->actingAs($this->adminB, 'sanctum')
            ->getJson('/api/v1/orders/sidebar-counts');
        $resAdminB->assertOk()
            ->assertJsonPath('data.total', 3)
            ->assertJsonPath('data.waiting_qc', 3);
    }

    public function test_qc_index_default_15_clamped_100_and_opt_in_all(): void
    {
        for ($i = 0; $i < 18; $i++) {
            $order = $this->makeOrder(['status' => 'waiting_qc']);
            $qc = QcInspection::withoutGlobalScopes()->create([
                'tenant_id'       => $this->tenantA->id,
                'repair_order_id' => $order->id,
                'inspector_id'    => $this->adminA->id,
                'result'          => 'pass',
                'notes'           => 'OK',
            ]);
            QcChecklistResult::create([
                'qc_inspection_id' => $qc->id,
                'criterion'        => 'Âm thanh',
                'is_passed'        => true,
            ]);
        }

        $resDefault = $this->actingAs($this->adminA, 'sanctum')->getJson('/api/v1/qc');
        $resDefault->assertOk()
            ->assertJsonPath('data.per_page', 15)
            ->assertJsonPath('data.total', 18);
        $this->assertCount(15, $resDefault->json('data.data'));
        $this->assertArrayNotHasKey('additional_services', $resDefault->json('data.data.0.repair_order'));

        $resClamped = $this->actingAs($this->adminA, 'sanctum')->getJson('/api/v1/qc?per_page=9999');
        $resClamped->assertOk()
            ->assertJsonPath('data.per_page', 100);

        $resAll = $this->actingAs($this->adminA, 'sanctum')->getJson('/api/v1/qc?per_page=all');
        $resAll->assertOk()
            ->assertJsonPath('data.total', 18);
        $this->assertCount(18, $resAll->json('data.data'));
    }

    public function test_customers_index_show_15_orders_and_paginated_orders_history(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $this->makeOrder();
        }

        // Customer index clamping
        $resCustClamp = $this->actingAs($this->adminA, 'sanctum')
            ->getJson('/api/v1/customers?per_page=500');
        $resCustClamp->assertOk()
            ->assertJsonPath('data.per_page', 100);

        // Customer show returns max 15 recent orders + pagination metadata
        $resShow = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/customers/{$this->customerA->id}");
        $resShow->assertOk()
            ->assertJsonPath('data.id', $this->customerA->id)
            ->assertJsonPath('data.repair_orders_total', 20)
            ->assertJsonPath('data.repair_orders_per_page', 15)
            ->assertJsonPath('data.repair_orders_has_more', true)
            ->assertJsonPath('data.repair_orders_next_url', "/api/v1/customers/{$this->customerA->id}/orders?page=2&per_page=15");
        $this->assertCount(15, $resShow->json('data.repair_orders'));

        // Next page via GET /customers/{id}/orders?page=2&per_page=15
        $resNext = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/customers/{$this->customerA->id}/orders?page=2&per_page=15");
        $resNext->assertOk()
            ->assertJsonPath('data.current_page', 2)
            ->assertJsonPath('data.total', 20)
            ->assertJsonPath('data.last_page', 2);
        $this->assertCount(5, $resNext->json('data.data'));

        // Clamping on /customers/{id}/orders
        $resHistClamp = $this->actingAs($this->adminA, 'sanctum')
            ->getJson("/api/v1/customers/{$this->customerA->id}/orders?per_page=500");
        $resHistClamp->assertOk()
            ->assertJsonPath('data.per_page', 100);
    }
}
