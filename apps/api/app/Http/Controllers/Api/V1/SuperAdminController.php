<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\RepairOrder;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\DashboardCacheService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

class SuperAdminController extends Controller
{
    /**
     * Bổ sung thông tin Chủ tiệm và Hoạt động / Thiết bị cuối cho danh sách gian hàng bằng 2 batch queries (chống N+1).
     */
    protected function enrichStoresWithActivity(Collection $items): Collection
    {
        $tenantIds = $items->pluck('id')->filter()->values()->all();
        if (empty($tenantIds)) {
            return $items;
        }

        // 1. Lấy tài khoản admin đầu tiên của mỗi gian hàng
        $ownersByTenant = User::withoutGlobalScope(TenantScope::class)
            ->whereIn('tenant_id', $tenantIds)
            ->where('role', 'admin')
            ->orderBy('id')
            ->get(['id', 'tenant_id', 'name'])
            ->groupBy('tenant_id')
            ->map(fn (Collection $group) => $group->first());

        // 2. Lấy bản ghi AuditLog mới nhất của mỗi gian hàng
        $latestLogsByTenant = AuditLog::query()
            ->whereIn('tenant_id', $tenantIds)
            ->whereIn(
                'id',
                AuditLog::query()
                    ->selectRaw('MAX(id)')
                    ->whereIn('tenant_id', $tenantIds)
                    ->groupBy('tenant_id')
            )
            ->get()
            ->keyBy('tenant_id');

        foreach ($items as $tenant) {
            $owner = $ownersByTenant->get($tenant->id);
            $lastLog = $latestLogsByTenant->get($tenant->id);
            $metadata = is_array($lastLog?->metadata) ? $lastLog->metadata : [];

            $tenant->setAttribute('owner_name', $owner?->name);
            $tenant->setAttribute('last_activity_at', $lastLog?->created_at?->toISOString());
            $tenant->setAttribute('last_activity_action', $lastLog?->action);
            $tenant->setAttribute('last_ip', $lastLog?->ip_address);
            $tenant->setAttribute('last_device', $metadata['device_summary'] ?? null);
        }

        return $items;
    }

    /**
     * Thống kê tổng quan nền tảng cho Super Admin.
     */
    public function dashboardStats(Request $request): JsonResponse
    {
        $stats = DashboardCacheService::remember(
            'platform',
            'platform_dashboard_stats',
            0,
            null,
            [],
            60,
            function (): array {
                $tenantStats = Tenant::query()
                    ->selectRaw("
                        COUNT(*) as total_tenants,
                        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_tenants,
                        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_tenants,
                        SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_tenants
                    ")
                    ->first();

                return [
                    'total_tenants'       => (int) ($tenantStats->total_tenants ?? 0),
                    'active_tenants'      => (int) ($tenantStats->active_tenants ?? 0),
                    'pending_tenants'     => (int) ($tenantStats->pending_tenants ?? 0),
                    'suspended_tenants'   => (int) ($tenantStats->suspended_tenants ?? 0),
                    'total_branches'      => Branch::withoutGlobalScope(TenantScope::class)->count(),
                    'total_repair_orders' => RepairOrder::withoutGlobalScope(TenantScope::class)->count(),
                ];
            }
        );

        return $this->success($stats, 'Lấy thống kê nền tảng thành công.');
    }

    /**
     * Danh sách toàn bộ gian hàng trên nền tảng kèm tìm kiếm và phân trang.
     */
    public function stores(Request $request): JsonResponse
    {
        $query = Tenant::withCount([
            'branches'     => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
            'users'        => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
            'repairOrders' => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
        ]);

        if ($status = $request->input('status')) {
            if ($status === 'new_7d') {
                $query->where('created_at', '>=', now()->subDays(7));
            } elseif ($status !== 'all') {
                $query->where('status', $status);
            }
        }

        $rawSearch = $request->input('q') ?? $request->input('search');
        if ($rawSearch !== null && trim((string) $rawSearch) !== '') {
            $search = trim((string) $rawSearch);
            $query->where(function ($q) use ($search) {
                $q->where('code', 'like', "%{$search}%")
                    ->orWhere('name', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhereHas('users', fn ($uq) => $uq->withoutGlobalScope(TenantScope::class)
                        ->where('role', 'admin')
                        ->where('name', 'like', "%{$search}%"));
            });
        }

        if ($request->boolean('all') || $request->input('per_page') === 'all') {
            $items = $query->orderBy('id', 'desc')->limit(1000)->get();
            $this->enrichStoresWithActivity($items);
            $total = $items->count();

            return $this->success([
                'current_page'   => 1,
                'data'           => $items,
                'first_page_url' => $request->fullUrlWithQuery(['page' => 1]),
                'from'           => $total > 0 ? 1 : null,
                'last_page'      => 1,
                'last_page_url'  => $request->fullUrlWithQuery(['page' => 1]),
                'next_page_url'  => null,
                'path'           => $request->url(),
                'per_page'       => max($total, 1),
                'prev_page_url'  => null,
                'to'             => $total > 0 ? $total : null,
                'total'          => $total,
            ], 'Lấy danh sách gian hàng thành công.');
        }

        $perPage = max(1, min(100, (int) $request->input('per_page', 15)));
        $stores = $query->orderBy('id', 'desc')->paginate($perPage);
        $this->enrichStoresWithActivity($stores->getCollection());

        return $this->success($stores, 'Lấy danh sách gian hàng thành công.');
    }

    /**
     * Phê duyệt gian hàng mới: kích hoạt tenant và user chủ tiệm, gia hạn 1 năm.
     */
    public function approveStore(Request $request, int|string $id): JsonResponse
    {
        $tenant = Tenant::findOrFail($id);
        $oldStatus = $tenant->status;

        $expiresAt = $tenant->expires_at ?? now()->addYear();
        $tenant->update([
            'status'        => 'active',
            'trial_ends_at' => $tenant->trial_ends_at ?? $expiresAt,
            'expires_at'    => $expiresAt,
        ]);

        $defaultBranch = Branch::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $tenant->id)
            ->first();

        if (! $defaultBranch) {
            $baseBranchCode = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', substr($tenant->code, 0, 10))) ?: 'CN';
            $branchCode = $baseBranchCode . '-CN1';
            while (Branch::withoutGlobalScope(TenantScope::class)->where('code', $branchCode)->exists()) {
                $branchCode = $baseBranchCode . '-' . strtoupper(substr(uniqid(), -4));
            }

            $defaultBranch = Branch::withoutGlobalScope(TenantScope::class)->create([
                'tenant_id' => $tenant->id,
                'code'      => $branchCode,
                'name'      => $tenant->name . ' - Chi nhánh chính',
                'address'   => 'Trụ sở chính',
                'phone'     => $tenant->phone ?? '',
                'is_active' => true,
            ]);
        }

        // Kích hoạt tài khoản chủ tiệm
        User::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $tenant->id)
            ->where('role', 'admin')
            ->update([
                'is_active' => true,
                'branch_id' => $defaultBranch->id,
            ]);

        app(AuditLogService::class)->log(
            $tenant->id,
            $request->user(),
            'store_approved',
            $tenant,
            "Phê duyệt gian hàng {$tenant->name} ({$tenant->code})",
            ['store_code' => $tenant->code, 'store_name' => $tenant->name],
            ['status' => $oldStatus],
            ['status' => 'active']
        );

        return $this->success($tenant->fresh(), 'Phê duyệt gian hàng thành công.');
    }

    /**
     * Tạm khóa gian hàng: chặn toàn bộ truy cập của người dùng thuộc tenant.
     */
    public function suspendStore(Request $request, int|string $id): JsonResponse
    {
        $tenant = Tenant::findOrFail($id);
        $oldStatus = $tenant->status;

        $tenant->update([
            'status' => 'suspended',
        ]);

        app(AuditLogService::class)->log(
            $tenant->id,
            $request->user(),
            'store_suspended',
            $tenant,
            "Tạm khóa gian hàng {$tenant->name} ({$tenant->code})",
            ['store_code' => $tenant->code, 'store_name' => $tenant->name],
            ['status' => $oldStatus],
            ['status' => 'suspended']
        );

        return $this->success($tenant->fresh(), 'Tạm khóa gian hàng thành công.');
    }

    /**
     * Mở khóa / kích hoạt lại gian hàng.
     */
    public function activateStore(Request $request, int|string $id): JsonResponse
    {
        $tenant = Tenant::findOrFail($id);
        $oldStatus = $tenant->status;

        $tenant->update([
            'status' => 'active',
        ]);

        app(AuditLogService::class)->log(
            $tenant->id,
            $request->user(),
            'store_activated',
            $tenant,
            "Kích hoạt lại gian hàng {$tenant->name} ({$tenant->code})",
            ['store_code' => $tenant->code, 'store_name' => $tenant->name],
            ['status' => $oldStatus],
            ['status' => 'active']
        );

        return $this->success($tenant->fresh(), 'Kích hoạt lại gian hàng thành công.');
    }
}
