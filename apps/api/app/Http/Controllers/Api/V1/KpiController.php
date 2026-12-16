<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Part;
use App\Models\QcInspection;
use App\Models\RepairOrder;
use App\Models\User;
use App\Services\DashboardCacheService;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class KpiController extends Controller
{
    /**
     * Thống kê KPI hiệu suất nhân sự và kỹ thuật viên.
     *
     * Truy vấn tổng hợp số lượng đơn đã sửa theo KTV từ bảng repair_orders:
     * - Tổng đơn hoàn tất (completed)
     * - Đơn bảo hành / sửa lại (rework_needed)
     * - Tỉ lệ đạt QC (qc_pass_rate)
     * - Thời gian xử lý trung bình (avg_processing_time)
     */
    public function staff(Request $request): JsonResponse
    {
        $user = $request->user();
        $isAdminOrSuper = $user && in_array($user->role, ['admin', 'super_admin'], true);
        $canViewRevenue = $user && in_array($user->role, ['admin', 'super_admin', 'manager'], true);

        $branchId = $request->input('branch_id');
        if (! $isAdminOrSuper && $user && $user->branch_id) {
            $branchId = $user->branch_id;
        }

        $techId = $request->input('technician_id');
        $roleFilter = $request->input('role');
        $tz = 'Asia/Ho_Chi_Minh';
        $fromDate = $request->input('from_date', $request->input('date_from'));
        $toDate = $request->input('to_date', $request->input('date_to'));
        $dateInput = $request->input('date', $request->input('target_date'));
        $periodInput = $request->input('period');

        if (! $fromDate && ! $toDate && ($dateInput || $periodInput)) {
            $anchorDate = $dateInput ? Carbon::parse($dateInput, $tz) : Carbon::today($tz);
            switch ($periodInput) {
                case 'today':
                    $fromDate = $anchorDate->copy()->toDateString();
                    $toDate = $anchorDate->copy()->toDateString();
                    break;
                case 'yesterday':
                    $yesterday = $anchorDate->copy()->subDay()->toDateString();
                    $fromDate = $yesterday;
                    $toDate = $yesterday;
                    break;
                case '7_days':
                    $fromDate = $anchorDate->copy()->subDays(6)->toDateString();
                    $toDate = $anchorDate->copy()->toDateString();
                    break;
                case '14_days':
                    $fromDate = $anchorDate->copy()->subDays(13)->toDateString();
                    $toDate = $anchorDate->copy()->toDateString();
                    break;
                case '30_days':
                    $fromDate = $anchorDate->copy()->subDays(29)->toDateString();
                    $toDate = $anchorDate->copy()->toDateString();
                    break;
                case 'this_month':
                    $fromDate = $anchorDate->copy()->startOfMonth()->toDateString();
                    $toDate = $anchorDate->copy()->endOfMonth()->toDateString();
                    break;
                default:
                    if ($dateInput) {
                        $fromDate = $anchorDate->copy()->toDateString();
                        $toDate = $anchorDate->copy()->toDateString();
                    }
                    break;
            }
        }
        if ($fromDate && ! $toDate) {
            $toDate = $fromDate;
        } elseif (! $fromDate && $toDate) {
            $fromDate = $toDate;
        }
        if ($fromDate && $toDate && $fromDate > $toDate) {
            [$fromDate, $toDate] = [$toDate, $fromDate];
        }

        $queryTechnicians = ! $roleFilter || $roleFilter === 'all' || in_array($roleFilter, ['technician', 'tech'], true);
        $queryCskh = ! $roleFilter || $roleFilter === 'all' || $roleFilter === 'cskh';

        $tenantId = $user && $user->tenant_id && $user->role !== 'super_admin' ? (int) $user->tenant_id : 0;
        $branchIdInt = ($branchId && $branchId !== 'all' && is_numeric($branchId)) ? (int) $branchId : 0;
        $cacheParams = [
            'can_view_revenue' => $canViewRevenue,
            'tech_id'          => $techId ? (int) $techId : 0,
            'role'             => (string) ($roleFilter ?? ''),
            'from_date'        => (string) ($fromDate ?? ''),
            'to_date'          => (string) ($toDate ?? ''),
            'view'             => (string) ($request->input('view') ?? ''),
            'flat'             => $request->boolean('flat'),
            'branch_raw'       => (string) ($branchId ?? ''),
        ];

        $payload = DashboardCacheService::remember('kpi', 'kpi_staff', $tenantId, $branchIdInt, $cacheParams, 60, function () use (
            $user,
            $canViewRevenue,
            $branchId,
            $techId,
            $roleFilter,
            $fromDate,
            $toDate,
            $queryTechnicians,
            $queryCskh,
            $request
        ) {
        // 1. Lọc và thống kê nhân viên kỹ thuật
        $technicians = collect();
        $staffKpis = [];
        $totalSystemOrders = 0;
        $totalSystemCompleted = 0;
        $totalSystemRework = 0;
        $totalSystemWarranty = 0;
        $allSystemDurations = [];
        $totalSystemQcTotal = 0;
        $totalSystemQcPassed = 0;

        if ($queryTechnicians) {
            $userQuery = User::whereIn('role', ['technician', 'tech']);

            if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                $userQuery->where('tenant_id', $user->tenant_id);
            }

            if ($branchId && $branchId !== 'all') {
                $userQuery->where('branch_id', $branchId);
            }

            if ($techId) {
                $userQuery->where('id', $techId);
            }

            $technicians = $userQuery->with('branch:id,name,code')->get([
                'id',
                'tenant_id',
                'branch_id',
                'name',
                'email',
                'phone',
                'role',
                'avatar_url',
                'is_active',
            ]);

            // Nếu chỉ định technician_id cụ thể nhưng user mang vai trò khác (ví dụ admin test)
            if ($techId && $technicians->isEmpty()) {
                $fallbackTechQuery = User::where('id', $techId)->with('branch:id,name,code');
                if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                    $fallbackTechQuery->where('tenant_id', $user->tenant_id);
                }
                $technicians = $fallbackTechQuery->get([
                    'id',
                    'tenant_id',
                    'branch_id',
                    'name',
                    'email',
                    'phone',
                    'role',
                    'avatar_url',
                    'is_active',
                ]);
            }

            // Nếu không có KTV nào thỏa mãn và không có techId/branchId, fallback trong tenant
            if ($technicians->isEmpty() && ! $techId && ! $branchId) {
                $fallbackAllQuery = User::whereIn('role', ['technician', 'tech'])->with('branch:id,name,code');
                if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                    $fallbackAllQuery->where('tenant_id', $user->tenant_id);
                }
                $technicians = $fallbackAllQuery->limit(10)->get([
                    'id',
                    'tenant_id',
                    'branch_id',
                    'name',
                    'email',
                    'phone',
                    'role',
                    'avatar_url',
                    'is_active',
                ]);
            }

            $techIds = $technicians->pluck('id')->all();
            $techOrderStats = collect();
            $techQcStats = collect();

            if (! empty($techIds)) {
                $driver = DB::connection()->getDriverName();
                $startCol = 'COALESCE(repair_orders.repair_started_at, repair_orders.tech_accepted_at, repair_orders.created_at)';
                if ($driver === 'sqlite') {
                    $durationExpr = "CASE
                        WHEN repair_orders.repair_completed_at IS NOT NULL AND {$startCol} IS NOT NULL
                        THEN ABS((julianday(repair_orders.repair_completed_at) - julianday({$startCol})) * 1440.0)
                        ELSE NULL
                    END";
                } else {
                    $durationExpr = "CASE
                        WHEN repair_orders.repair_completed_at IS NOT NULL AND {$startCol} IS NOT NULL
                        THEN ABS(TIMESTAMPDIFF(SECOND, {$startCol}, repair_orders.repair_completed_at)) / 60.0
                        ELSE NULL
                    END";
                }

                // Subquery không tương quan (dedup theo repair_order_id) thay cho 2 correlated EXISTS lặp theo từng dòng
                $failedQcOrderIdsSub = DB::table('qc_inspections')
                    ->where('result', 'fail')
                    ->select('repair_order_id')
                    ->distinct();

                $ordersStatsQuery = RepairOrder::query()
                    ->leftJoinSub($failedQcOrderIdsSub, 'failed_qc_orders', function ($join) {
                        $join->on('failed_qc_orders.repair_order_id', '=', 'repair_orders.id');
                    })
                    ->whereIn('repair_orders.technician_id', $techIds)
                    ->selectRaw("
                        repair_orders.technician_id,
                        COUNT(*) AS total_orders,
                        SUM(CASE WHEN repair_orders.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
                        COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' THEN repair_orders.total_price ELSE 0 END), 0) AS revenue_generated,
                        SUM(CASE WHEN repair_orders.status IN ('assigned', 'in_repair', 'waiting_parts', 'waiting_qc') THEN 1 ELSE 0 END) AS in_repair_count,
                        SUM(CASE WHEN repair_orders.status = 'rework_needed' OR failed_qc_orders.repair_order_id IS NOT NULL THEN 1 ELSE 0 END) AS rework_count,
                        SUM(CASE WHEN repair_orders.status = 'rework_needed'
                            OR repair_orders.order_type = 'warranty'
                            OR repair_orders.claim_id IS NOT NULL
                            OR repair_orders.parent_order_id IS NOT NULL
                            OR failed_qc_orders.repair_order_id IS NOT NULL THEN 1 ELSE 0 END) AS warranty_count,
                        SUM(CASE WHEN repair_orders.qc_passed_at IS NOT NULL OR repair_orders.status IN ('ready_for_return', 'waiting_pickup', 'completed', 'rework_needed') THEN 1 ELSE 0 END) AS fallback_qc_eligible,
                        SUM(CASE WHEN repair_orders.qc_passed_at IS NOT NULL OR repair_orders.status IN ('ready_for_return', 'waiting_pickup', 'completed') THEN 1 ELSE 0 END) AS fallback_qc_passed,
                        AVG({$durationExpr}) AS avg_duration_minutes,
                        COALESCE(SUM({$durationExpr}), 0) AS sum_duration_minutes,
                        COUNT({$durationExpr}) AS count_duration_orders
                    ");

                $qcStatsQuery = \App\Models\QcInspection::withoutGlobalScopes()
                    ->join('repair_orders', 'qc_inspections.repair_order_id', '=', 'repair_orders.id')
                    ->whereIn('repair_orders.technician_id', $techIds)
                    ->selectRaw("
                        repair_orders.technician_id,
                        COUNT(qc_inspections.id) AS qc_total,
                        SUM(CASE WHEN qc_inspections.result = 'pass' THEN 1 ELSE 0 END) AS qc_passed
                    ");

                if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                    $ordersStatsQuery->where('repair_orders.tenant_id', $user->tenant_id);
                    $qcStatsQuery->where('repair_orders.tenant_id', $user->tenant_id);
                }

                if ($branchId && $branchId !== 'all') {
                    $ordersStatsQuery->where('repair_orders.branch_id', $branchId);
                    $qcStatsQuery->where('repair_orders.branch_id', $branchId);
                }

                if ($fromDate) {
                    $fromBound = Carbon::parse($fromDate)->startOfDay();
                    $ordersStatsQuery->where('repair_orders.created_at', '>=', $fromBound);
                    $qcStatsQuery->where('repair_orders.created_at', '>=', $fromBound);
                }

                if ($toDate) {
                    $toBound = Carbon::parse($toDate)->endOfDay();
                    $ordersStatsQuery->where('repair_orders.created_at', '<=', $toBound);
                    $qcStatsQuery->where('repair_orders.created_at', '<=', $toBound);
                }

                $techOrderStats = $ordersStatsQuery
                    ->groupBy('repair_orders.technician_id')
                    ->get()
                    ->keyBy('technician_id');

                $techQcStats = $qcStatsQuery
                    ->groupBy('repair_orders.technician_id')
                    ->get()
                    ->keyBy('technician_id');
            }

            foreach ($technicians as $tech) {
                $stat = $techOrderStats->get($tech->id);
                $qcStat = $techQcStats->get($tech->id);

                $orderCount = (int) ($stat->total_orders ?? 0);
                $completedCount = (int) ($stat->completed_count ?? 0);

                // Doanh thu dịch vụ tạo ra (Task 1.1 & 1.2)
                $revenueGenerated = (float) ($stat->revenue_generated ?? 0);
                $revenueGeneratedFormatted = number_format($revenueGenerated, 0, ',', '.') . ' ₫';

                if (! $canViewRevenue) {
                    $revenueGenerated = null;
                    $revenueGeneratedFormatted = null;
                }

                // Đơn sửa lại / bảo hành (rework_needed hoặc fail QC)
                $reworkCount = (int) ($stat->rework_count ?? 0);

                // Tỷ lệ bảo hành / sửa lại của KTV
                $techWarrantyCount = (int) ($stat->warranty_count ?? 0);
                $techWarrantyRate = $completedCount > 0
                    ? round(($techWarrantyCount / $completedCount) * 100, 1)
                    : 0.0;

                // Tỉ lệ đạt QC
                $qcTotal = (int) ($qcStat->qc_total ?? 0);
                $qcPassed = (int) ($qcStat->qc_passed ?? 0);

                if ($qcTotal > 0) {
                    $qcPassRate = round(($qcPassed / $qcTotal) * 100, 1);
                } else {
                    $eligibleCount = (int) ($stat->fallback_qc_eligible ?? 0);
                    $passedCount = (int) ($stat->fallback_qc_passed ?? 0);
                    $qcPassRate = $eligibleCount > 0
                        ? round(($passedCount / $eligibleCount) * 100, 1)
                        : null;
                }

                // Thời gian xử lý trung bình (phút)
                $durationOrdersCount = (int) ($stat->count_duration_orders ?? 0);
                $avgMinutes = $durationOrdersCount > 0 ? round((float) $stat->avg_duration_minutes, 1) : 0.0;
                $avgHours = round($avgMinutes / 60, 2);

                $hoursPart = floor($avgMinutes / 60);
                $minsPart = round($avgMinutes % 60);
                $formattedTime = $hoursPart > 0 ? "{$hoursPart}h {$minsPart}m" : "{$minsPart}m";

                // Tích lũy số liệu toàn hệ thống
                $totalSystemOrders += $orderCount;
                $totalSystemCompleted += $completedCount;
                $totalSystemRework += $reworkCount;
                $totalSystemWarranty += $techWarrantyCount;
                $totalSystemQcTotal += $qcTotal;
                $totalSystemQcPassed += $qcPassed;
                if ($durationOrdersCount > 0) {
                    $allSystemDurations[] = [
                        'sum'   => (float) ($stat->sum_duration_minutes ?? 0),
                        'count' => $durationOrdersCount,
                    ];
                }

                $roleLabel = match ($tech->role) {
                    'technician', 'tech' => 'Kỹ thuật viên',
                    'cskh'               => 'CSKH',
                    'qc'                 => 'Kiểm định QC',
                    default              => 'Kỹ thuật viên',
                };

                // Điểm đánh giá (rating) và trend tính động từ dữ liệu thực tế
                $rating = null;
                if ($orderCount > 0) {
                    if ($qcPassRate !== null) {
                        $score = round(($qcPassRate / 100) * 5, 1);
                        $rating = "{$score}/5";
                    } elseif ($completedCount > 0) {
                        $score = round(($completedCount / $orderCount) * 5, 1);
                        $rating = "{$score}/5";
                    }
                }

                $staffKpis[] = [
                    'id'                           => $tech->id,
                    'technician_id'                => $tech->id,
                    'name'                         => $tech->name,
                    'email'                        => $tech->email,
                    'phone'                        => $tech->phone,
                    'role'                         => $roleLabel,
                    'user_role'                    => $tech->role,
                    'branch_id'                    => $tech->branch_id,
                    'branch_name'                  => $tech->branch?->name,
                    'count'                        => "{$orderCount} đơn",
                    'total_orders'                 => $orderCount,
                    'completed'                    => $completedCount,
                    'rework_needed'                => $reworkCount,
                    'warranty_count'               => $techWarrantyCount,
                    'warranty_rate'                => $techWarrantyRate,
                    'warranty_rate_formatted'      => "{$techWarrantyRate}%",
                    'in_repair'                    => (int) ($stat->in_repair_count ?? 0),
                    'qc_passed'                    => $qcPassed,
                    'qc_total'                     => $qcTotal,
                    'qc_pass_rate'                 => $qcPassRate,
                    'qcPass'                       => $qcPassRate !== null ? "{$qcPassRate}%" : null,
                    'rating'                       => $rating,
                    'trend'                        => null,
                    'avg_processing_time_minutes'  => $avgMinutes,
                    'avg_processing_time_hours'    => $avgHours,
                    'avg_processing_time_formatted'=> $formattedTime,
                    'revenue_generated'            => $revenueGenerated,
                    'revenue_generated_formatted'  => $revenueGeneratedFormatted,
                ];
            }
        }

        // 2. Lọc và thống kê nhân sự CSKH (Task 1.3)
        $cskhUsers = collect();
        $cskhKpis = [];

        if ($queryCskh) {
            $cskhQuery = User::where('role', 'cskh');

            if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                $cskhQuery->where('tenant_id', $user->tenant_id);
            }

            if ($branchId && $branchId !== 'all') {
                $cskhQuery->where('branch_id', $branchId);
            }

            $cskhUsers = $cskhQuery->with('branch:id,name,code')->get([
                'id',
                'tenant_id',
                'branch_id',
                'name',
                'email',
                'phone',
                'role',
                'avatar_url',
                'is_active',
            ]);
            $cskhIds = $cskhUsers->pluck('id')->all();

            $cskhOrderStats = collect();

            if (! empty($cskhIds)) {
                $cskhOrdersQuery = RepairOrder::query()
                    ->whereIn('repair_orders.created_by_user_id', $cskhIds)
                    ->selectRaw("
                        repair_orders.created_by_user_id,
                        COUNT(*) AS created_count,
                        SUM(CASE WHEN repair_orders.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
                        COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' THEN repair_orders.total_price ELSE 0 END), 0) AS revenue_generated
                    ");

                if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                    $cskhOrdersQuery->where('repair_orders.tenant_id', $user->tenant_id);
                }

                if ($branchId && $branchId !== 'all') {
                    $cskhOrdersQuery->where('repair_orders.branch_id', $branchId);
                }

                if ($fromDate) {
                    $cskhOrdersQuery->where('repair_orders.created_at', '>=', Carbon::parse($fromDate)->startOfDay());
                }

                if ($toDate) {
                    $cskhOrdersQuery->where('repair_orders.created_at', '<=', Carbon::parse($toDate)->endOfDay());
                }

                $cskhOrderStats = $cskhOrdersQuery
                    ->groupBy('repair_orders.created_by_user_id')
                    ->get()
                    ->keyBy('created_by_user_id');
            }

            foreach ($cskhUsers as $cskh) {
                $cskhStat = $cskhOrderStats->get($cskh->id);
                $createdCount = (int) ($cskhStat->created_count ?? 0);
                $completedCount = (int) ($cskhStat->completed_count ?? 0);
                $conversionRate = $createdCount > 0 ? round(($completedCount / $createdCount) * 100, 1) : 0.0;

                $cskhRevenue = (float) ($cskhStat->revenue_generated ?? 0);
                $cskhRevenueFormatted = number_format($cskhRevenue, 0, ',', '.') . ' ₫';

                if (! $canViewRevenue) {
                    $cskhRevenue = null;
                    $cskhRevenueFormatted = null;
                }

                $cskhKpis[] = [
                    'id'                          => $cskh->id,
                    'user_id'                     => $cskh->id,
                    'name'                        => $cskh->name,
                    'email'                       => $cskh->email,
                    'phone'                       => $cskh->phone,
                    'role'                        => 'CSKH',
                    'user_role'                   => 'cskh',
                    'branch_id'                   => $cskh->branch_id,
                    'branch_name'                 => $cskh->branch?->name,
                    'count'                       => "{$createdCount} đơn",
                    'total_orders'                => $createdCount,
                    'orders_created_count'        => $createdCount,
                    'completed'                   => $completedCount,
                    'orders_completed_count'      => $completedCount,
                    'conversion_rate'             => $conversionRate,
                    'conversion_rate_formatted'   => "{$conversionRate}%",
                    'revenue_generated'           => $cskhRevenue,
                    'revenue_generated_formatted' => $cskhRevenueFormatted,
                ];
            }
        }

        // Tính tổng hợp hệ thống
        $durationSum = array_sum(array_column($allSystemDurations, 'sum'));
        $durationCount = array_sum(array_column($allSystemDurations, 'count'));
        $systemAvgMinutes = $durationCount > 0 ? round($durationSum / $durationCount, 1) : 0.0;
        $systemAvgHours = round($systemAvgMinutes / 60, 2);
        $systemAvgDays = round($systemAvgHours / 8, 1); // 8 giờ làm việc / ngày
        $systemHoursPart = floor($systemAvgMinutes / 60);
        $systemMinsPart = round($systemAvgMinutes % 60);
        $systemFormattedTime = $systemHoursPart > 0 ? "{$systemHoursPart}h {$systemMinsPart}m" : "{$systemMinsPart}m";

        $systemQcRate = $totalSystemQcTotal > 0
            ? round(($totalSystemQcPassed / $totalSystemQcTotal) * 100, 1)
            : ($totalSystemCompleted > 0 ? 100.0 : null);

        $customerSatisfaction = null;
        if ($totalSystemCompleted > 0 && $systemQcRate !== null) {
            $csScore = round(($systemQcRate / 100) * 5, 2);
            $customerSatisfaction = str_replace('.', ',', (string) $csScore) . ' / 5';
        }

        $systemWarrantyRate = $totalSystemCompleted > 0
            ? round(($totalSystemWarranty / $totalSystemCompleted) * 100, 1)
            : 0.0;

        $summary = [
            'total_technicians'            => count($technicians),
            'total_cskh'                   => count($cskhUsers),
            'total_orders'                 => $totalSystemOrders,
            'total_completed'              => $totalSystemCompleted,
            'completed'                    => $totalSystemCompleted,
            'total_rework'                 => $totalSystemRework,
            'rework_needed'                => $totalSystemRework,
            'warranty_count'               => $totalSystemWarranty,
            'warranty_rate'                => $systemWarrantyRate,
            'warranty_rate_formatted'      => "{$systemWarrantyRate}%",
            'qc_pass_rate'                 => $systemQcRate,
            'avg_processing_time_minutes'  => $systemAvgMinutes,
            'avg_processing_time_hours'    => $systemAvgHours,
            'avg_processing_time_formatted'=> $systemFormattedTime,
            'avg_repair_days'              => $systemAvgDays > 0 ? (str_replace('.', ',', (string) $systemAvgDays) . ' ngày') : null,
            'customer_satisfaction'        => $customerSatisfaction,
            'from_date'                    => $fromDate,
            'to_date'                      => $toDate,
        ];

        // Xác định danh sách nhân sự chính trả về theo roleFilter
        if ($roleFilter === 'cskh') {
            $selectedStaff = $cskhKpis;
        } elseif (in_array($roleFilter, ['technician', 'tech'], true)) {
            $selectedStaff = $staffKpis;
        } elseif ($roleFilter === 'all') {
            $selectedStaff = array_merge($staffKpis, $cskhKpis);
        } else {
            // Mặc định trả về KTV trong staff để tương thích với các view hiện hữu
            $selectedStaff = $staffKpis;
        }

        // Nếu client yêu cầu chỉ lấy danh sách mảng KTV/CSKH phẳng
        if ($request->input('view') === 'list' || $request->boolean('flat')) {
            return $selectedStaff;
        }

        return [
            'summary'     => $summary,
            'staff'       => $selectedStaff,
            'technicians' => $staffKpis,
            'cskh'        => $cskhKpis,
            'from_date'   => $fromDate,
            'to_date'     => $toDate,
        ];
        });

        return $this->success($payload, 'Lấy thống kê KPI nhân sự thành công.');
    }

    /**
     * Thống kê KPI tổng quan cho Dashboard điều hành.
     *
     * Hỗ trợ bộ lọc: branch_id, period (7_days, 14_days, 30_days hoặc số ngày).
     * Trả về:
     * - active_orders: số đơn đang xử lý (chưa hoàn tất hoặc hủy)
     * - intake_today: số đơn tiếp nhận hôm nay
     * - monthly_revenue: tổng doanh thu đơn hoàn tất trong tháng
     * - monthly_revenue_formatted: định dạng hiển thị tiền tệ
     * - completion_rate: tỷ lệ hoàn tất (%)
     * - status_distribution: phân bổ tất cả trạng thái
     * - workload_by_status: phân bổ khối lượng công việc theo nhóm
     * - revenue_chart: chuỗi điểm dữ liệu doanh thu N ngày gần nhất (mặc định 14 ngày)
     */
    public function dashboard(Request $request): JsonResponse
    {
        $user = $request->user();
        $isAdmin = $user && in_array($user->role, ['admin', 'super_admin'], true);
        $branchId = $request->input('branch_id');
        if (! $isAdmin && $user) {
            $branchId = $user->branch_id;
        }
        $periodInput = $request->input('period', '14_days');

        $daysCount = match ($periodInput) {
            '7_days'  => 7,
            '30_days' => 30,
            default   => is_numeric($periodInput) ? max(1, min(90, (int) $periodInput)) : 14,
        };

        $actionableLimitRaw = $request->input('actionable_limit', 15);
        $actionableLimit = is_numeric($actionableLimitRaw)
            ? max(1, min(100, (int) $actionableLimitRaw))
            : 15;

        $tz = 'Asia/Ho_Chi_Minh';
        $range = $this->resolveDateRange($request, $tz);
        $today = $range['today'];
        $todayStart = $range['today_start'];
        $todayEnd = $range['today_end'];
        $targetDateStr = $range['target_date_str'];
        $fromDateStr = $range['from_date_str'];
        $toDateStr = $range['to_date_str'];
        $fromDateStart = $range['from_date_start'];
        $toDateEnd = $range['to_date_end'];
        $startOfMonth = $range['start_of_month'];
        $endOfMonth = $range['end_of_month'];

        $tenantId = $user && $user->tenant_id && $user->role !== 'super_admin' ? (int) $user->tenant_id : 0;
        $branchIdInt = ($branchId && $branchId !== 'all' && is_numeric($branchId)) ? (int) $branchId : 0;
        $cacheParams = [
            'is_admin'         => $isAdmin,
            'period'           => (string) $periodInput,
            'days'             => $daysCount,
            'date'             => $targetDateStr,
            'from_date'        => $fromDateStr,
            'to_date'          => $toDateStr,
            'actionable_limit' => $actionableLimit,
            'branch_raw'       => (string) ($branchId ?? ''),
        ];

        $responsePayload = DashboardCacheService::remember('kpi', 'kpi_dashboard', $tenantId, $branchIdInt, $cacheParams, 45, function () use (
            $user,
            $isAdmin,
            $branchId,
            $daysCount,
            $actionableLimit,
            $tz,
            $today,
            $todayStart,
            $todayEnd,
            $targetDateStr,
            $fromDateStr,
            $toDateStr,
            $fromDateStart,
            $toDateEnd,
            $startOfMonth,
            $endOfMonth
        ): array {
            $baseQuery = RepairOrder::query();
            if ($branchId && $branchId !== 'all') {
                $baseQuery->where('repair_orders.branch_id', $branchId);
            }

            $inWorkshopStatuses = [
                'inspecting',
                'waiting_approval',
                'quote_pending',
                'waiting_tech',
                'assigned',
                'in_repair',
                'waiting_parts',
                'rework_needed',
                'waiting_qc',
                'qc_pending',
                'qc_inspecting',
            ];

            $normTotalExpr = $this->normalizeVndSqlExpr('COALESCE(repair_orders.total_price, 0)');
            $rawWorkshopExpr = 'CASE WHEN COALESCE(repair_orders.total_price, 0) > 1 THEN COALESCE(repair_orders.total_price, 0) ELSE COALESCE(repair_orders.initial_price, 0) END';
            $normWorkshopExpr = $this->normalizeVndSqlExpr($rawWorkshopExpr);
            $inWorkshopPlaceholders = implode(',', array_fill(0, count($inWorkshopStatuses), '?'));

            $nowCarbon = Carbon::now($tz);
            $twentyFourHoursAgo = $nowCarbon->copy()->subHours(24);

            // 1. Gộp toàn bộ thống kê trạng thái, tiếp nhận hôm nay, bảo hành, doanh thu tháng hoàn tất,
            //    đối soát và đếm waiting_parts / overdue vào 1 câu GROUP BY status duy nhất
            $statusBindings = array_merge(
                [
                    $todayStart->toDateTimeString(),
                    $todayEnd->toDateTimeString(),
                    $fromDateStart->toDateTimeString(),
                    $toDateEnd->toDateTimeString(),
                    $startOfMonth->toDateTimeString(),
                    $endOfMonth->toDateTimeString(),
                    $startOfMonth->toDateTimeString(),
                    $endOfMonth->toDateTimeString(),
                    $twentyFourHoursAgo->toDateTimeString(),
                ],
                $inWorkshopStatuses
            );

            $statusAggRows = (clone $baseQuery)
                ->selectRaw(
                    "repair_orders.status, " .
                    "COUNT(*) as count, " .
                    "SUM(CASE WHEN repair_orders.created_at BETWEEN ? AND ? THEN 1 ELSE 0 END) as intake_today_count, " .
                    "SUM(CASE WHEN repair_orders.order_type = 'warranty' OR repair_orders.claim_id IS NOT NULL THEN 1 ELSE 0 END) as warranty_claims_count, " .
                    "SUM(CASE WHEN repair_orders.status = 'completed' AND repair_orders.created_at BETWEEN ? AND ? THEN 1 ELSE 0 END) as selected_date_completed_count, " .
                    "COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' AND (repair_orders.handed_over_at BETWEEN ? AND ? OR (repair_orders.handed_over_at IS NULL AND repair_orders.updated_at BETWEEN ? AND ?)) THEN COALESCE(repair_orders.total_price, 0) ELSE 0 END), 0) as monthly_completed_revenue, " .
                    "SUM(CASE WHEN repair_orders.status NOT IN ('completed', 'cancelled', 'rejected') AND (repair_orders.status = 'waiting_parts' OR repair_orders.special_parts_status = 'pending') THEN 1 ELSE 0 END) as waiting_parts_count, " .
                    "SUM(CASE WHEN repair_orders.status NOT IN ('completed', 'cancelled', 'rejected', 'ready_for_return', 'waiting_pickup') AND repair_orders.created_at IS NOT NULL AND repair_orders.created_at <= ? THEN 1 ELSE 0 END) as overdue_count, " .
                    "COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' THEN {$normTotalExpr} ELSE 0 END), 0) as handed_over_revenue, " .
                    "COALESCE(SUM(CASE WHEN repair_orders.status IN ('ready_for_return', 'waiting_pickup') THEN {$normTotalExpr} ELSE 0 END), 0) as ready_for_pickup_amount, " .
                    "COALESCE(SUM(CASE WHEN repair_orders.status IN ({$inWorkshopPlaceholders}) THEN {$normWorkshopExpr} ELSE 0 END), 0) as in_workshop_amount",
                    $statusBindings
                )
                ->groupBy('status')
                ->get();

            $statusRawCounts = [];
            $intakeToday = 0;
            $warrantyClaimsCount = 0;
            $selectedDateCompletedOrders = 0;
            $monthlyRevenue = 0.0;
            $waitingPartsOrders = 0;
            $overdueOrdersCount = 0;
            $handedOverRevenue = 0.0;
            $readyForPickupAmount = 0.0;
            $inWorkshopAmount = 0.0;

            foreach ($statusAggRows as $row) {
                $st = (string) $row->status;
                $statusRawCounts[$st] = (int) $row->count;
                $intakeToday += (int) ($row->intake_today_count ?? 0);
                $warrantyClaimsCount += (int) ($row->warranty_claims_count ?? 0);
                $selectedDateCompletedOrders += (int) ($row->selected_date_completed_count ?? 0);
                $monthlyRevenue += (float) ($row->monthly_completed_revenue ?? 0);
                $waitingPartsOrders += (int) ($row->waiting_parts_count ?? 0);
                $overdueOrdersCount += (int) ($row->overdue_count ?? 0);
                if ($isAdmin) {
                    $handedOverRevenue += (float) ($row->handed_over_revenue ?? 0);
                    $readyForPickupAmount += (float) ($row->ready_for_pickup_amount ?? 0);
                    $inWorkshopAmount += (float) ($row->in_workshop_amount ?? 0);
                }
            }

            $totalOrders = array_sum($statusRawCounts);
            $completedOrders = (int) ($statusRawCounts['completed'] ?? 0);
            $activeOrders = max(
                0,
                $totalOrders
                - $completedOrders
                - (int) ($statusRawCounts['cancelled'] ?? 0)
                - (int) ($statusRawCounts['rejected'] ?? 0)
            );

            $dailyRevenue = 0.0;
            $dailyRevenueFormatted = '0 ₫';
            $selectedDateRevenue = 0.0;
            $selectedDateRevenueFormatted = '0 ₫';
            $monthlyRevenueFormatted = $this->formatCurrencyShort($monthlyRevenue);

            $handedOverCount = $completedOrders;
            $readyForPickupCount = (int) (($statusRawCounts['ready_for_return'] ?? 0) + ($statusRawCounts['waiting_pickup'] ?? 0));
            $inWorkshopCount = 0;
            foreach ($inWorkshopStatuses as $wsStatus) {
                $inWorkshopCount += (int) ($statusRawCounts[$wsStatus] ?? 0);
            }

            $totalUncollectedAmount = $readyForPickupAmount + $inWorkshopAmount;
            $totalUncollectedAmountFormatted = $this->formatCurrency($totalUncollectedAmount);

            if ($isAdmin) {
                $reconciliation = [
                    'handed_over_count'                  => $handedOverCount,
                    'handed_over_revenue'                => $handedOverRevenue,
                    'handed_over_revenue_formatted'      => $this->formatCurrency($handedOverRevenue),
                    'ready_for_pickup_count'             => $readyForPickupCount,
                    'ready_for_pickup_amount'            => $readyForPickupAmount,
                    'ready_for_pickup_amount_formatted'  => $this->formatCurrency($readyForPickupAmount),
                    'in_workshop_count'                  => $inWorkshopCount,
                    'in_workshop_amount'                 => $inWorkshopAmount,
                    'in_workshop_amount_formatted'       => $this->formatCurrency($inWorkshopAmount),
                    'total_uncollected_amount'           => $totalUncollectedAmount,
                    'total_uncollected_amount_formatted' => $totalUncollectedAmountFormatted,
                ];
            } else {
                $reconciliation = [
                    'handed_over_count'      => $handedOverCount,
                    'ready_for_pickup_count' => $readyForPickupCount,
                    'in_workshop_count'      => $inWorkshopCount,
                ];
            }

            // Phân bổ trạng thái toàn hệ thống
            $allStatuses = [
                'inspecting',
                'waiting_approval',
                'waiting_tech',
                'assigned',
                'in_repair',
                'waiting_parts',
                'rework_needed',
                'waiting_qc',
                'ready_for_return',
                'waiting_pickup',
                'completed',
                'cancelled',
                'rejected',
            ];

            $aliasMap = [
                'quote_pending'  => 'waiting_approval',
                'qc_pending'     => 'waiting_qc',
                'qc_inspecting'  => 'waiting_qc',
            ];

            $statusDistribution = [];
            foreach ($allStatuses as $status) {
                $statusDistribution[$status] = 0;
            }

            foreach ($statusRawCounts as $rawStatus => $count) {
                $targetStatus = $aliasMap[$rawStatus] ?? $rawStatus;
                $statusDistribution[$targetStatus] = ($statusDistribution[$targetStatus] ?? 0) + (int) $count;
            }

            // 2. Tài chính thuần SQL Aggregate cho Admin (không load full Eloquent collection vào RAM)
            $financialMetrics = [];
            $revenueChart = [];

            if ($isAdmin) {
                $monthlyPeriodStats = $this->aggregatePeriodFinancials($baseQuery, $startOfMonth, $endOfMonth);
                $monthlyTotalRevenue = $monthlyPeriodStats['total_revenue'];
                $monthlyCollectedAmount = $monthlyPeriodStats['collected_amount'];
                $monthlyUncollectedAmount = $monthlyPeriodStats['uncollected_amount'];

                $sameAsMonthRange = $fromDateStart->equalTo($startOfMonth) && $toDateEnd->equalTo($endOfMonth);
                $selectedDatePeriodStats = $sameAsMonthRange
                    ? $monthlyPeriodStats
                    : $this->aggregatePeriodFinancials($baseQuery, $fromDateStart, $toDateEnd);
                $selectedDateTotalRevenue = $selectedDatePeriodStats['total_revenue'];
                $selectedDateCollectedAmount = $selectedDatePeriodStats['collected_amount'];
                $selectedDateUncollectedAmount = $selectedDatePeriodStats['uncollected_amount'];

                $selectedDateRevenue = $selectedDateTotalRevenue;
                $selectedDateCompletedOrders = $selectedDatePeriodStats['completed_orders_count'];
                $selectedDateRevenueFormatted = $this->formatCurrencyShort($selectedDateRevenue);

                $periodTotalUncollected = $selectedDatePeriodStats['ready_for_pickup_amount'] + $selectedDatePeriodStats['in_workshop_amount'];
                $periodReconciliation = [
                    'handed_over_count'                  => $selectedDatePeriodStats['completed_orders_count'],
                    'handed_over_revenue'                => $selectedDatePeriodStats['handed_over_revenue'],
                    'handed_over_revenue_formatted'      => $this->formatCurrency($selectedDatePeriodStats['handed_over_revenue']),
                    'ready_for_pickup_count'             => $selectedDatePeriodStats['ready_for_pickup_orders_count'],
                    'ready_for_pickup_amount'            => $selectedDatePeriodStats['ready_for_pickup_amount'],
                    'ready_for_pickup_amount_formatted'  => $this->formatCurrency($selectedDatePeriodStats['ready_for_pickup_amount']),
                    'in_workshop_count'                  => $selectedDatePeriodStats['in_workshop_orders_count'],
                    'in_workshop_amount'                 => $selectedDatePeriodStats['in_workshop_amount'],
                    'in_workshop_amount_formatted'       => $this->formatCurrency($selectedDatePeriodStats['in_workshop_amount']),
                    'total_uncollected_amount'           => $periodTotalUncollected,
                    'total_uncollected_amount_formatted' => $this->formatCurrency($periodTotalUncollected),
                ];

                // Period Operational Summary & Period Workload By Status qua 1 câu GROUP BY status
                $periodStatusRows = (clone $baseQuery)
                    ->whereNotIn('repair_orders.status', ['cancelled', 'rejected'])
                    ->whereBetween('repair_orders.created_at', [$fromDateStart, $toDateEnd])
                    ->selectRaw(
                        "repair_orders.status, " .
                        "COUNT(*) as cnt, " .
                        "SUM(CASE WHEN repair_orders.status != 'completed' AND (repair_orders.status = 'waiting_parts' OR repair_orders.special_parts_status = 'pending') THEN 1 ELSE 0 END) as waiting_parts_cnt, " .
                        "SUM(CASE WHEN repair_orders.status NOT IN ('completed', 'ready_for_return', 'waiting_pickup') AND repair_orders.created_at IS NOT NULL AND repair_orders.created_at <= ? THEN 1 ELSE 0 END) as overdue_cnt",
                        [$twentyFourHoursAgo->toDateTimeString()]
                    )
                    ->groupBy('repair_orders.status')
                    ->get();

                $periodStatusCounts = [];
                $periodOpenCount = 0;
                $periodWaitingPartsCount = 0;
                $periodOverdueCount = 0;
                foreach ($periodStatusRows as $pRow) {
                    $st = (string) $pRow->status;
                    $cnt = (int) $pRow->cnt;
                    $mappedSt = $aliasMap[$st] ?? $st;
                    $periodStatusCounts[$mappedSt] = ($periodStatusCounts[$mappedSt] ?? 0) + $cnt;
                    if ($st !== 'completed') {
                        $periodOpenCount += $cnt;
                    }
                    $periodWaitingPartsCount += (int) ($pRow->waiting_parts_cnt ?? 0);
                    $periodOverdueCount += (int) ($pRow->overdue_cnt ?? 0);
                }

                $periodOperationalSummary = [
                    'active_orders'         => $periodOpenCount,
                    'waiting_pickup_orders' => $selectedDatePeriodStats['ready_for_pickup_orders_count'],
                    'waiting_parts_orders'  => $periodWaitingPartsCount,
                    'overdue_orders'        => $periodOverdueCount,
                ];

                $periodWorkloadByStatus = [
                    'inspecting'       => $periodStatusCounts['inspecting'] ?? 0,
                    'waiting_approval' => $periodStatusCounts['waiting_approval'] ?? 0,
                    'in_repair'        => ($periodStatusCounts['in_repair'] ?? 0)
                                        + ($periodStatusCounts['assigned'] ?? 0)
                                        + ($periodStatusCounts['waiting_tech'] ?? 0),
                    'waiting_parts'    => max((int) ($periodStatusCounts['waiting_parts'] ?? 0), $periodWaitingPartsCount),
                    'waiting_qc'       => ($periodStatusCounts['waiting_qc'] ?? 0)
                                        + ($periodStatusCounts['rework_needed'] ?? 0),
                    'ready_for_return' => ($periodStatusCounts['ready_for_return'] ?? 0)
                                        + ($periodStatusCounts['waiting_pickup'] ?? 0),
                ];

                // COGS thuần SQL Subquery (không tải danh sách ID đơn hàng vào PHP; bỏ qua khi kỳ không có đơn completed)
                $monthlyCogs = $monthlyPeriodStats['completed_orders_count'] > 0
                    ? $this->computePeriodCogs($baseQuery, $startOfMonth, $endOfMonth)
                    : 0.0;
                $selectedDateCogs = $sameAsMonthRange
                    ? $monthlyCogs
                    : ($selectedDatePeriodStats['completed_orders_count'] > 0
                        ? $this->computePeriodCogs($baseQuery, $fromDateStart, $toDateEnd)
                        : 0.0);

                $selectedDateGrossProfit = $selectedDateRevenue - $selectedDateCogs;
                $monthlyGrossProfit = $monthlyRevenue - $monthlyCogs;

                $selectedDateGrossProfitMargin = $selectedDateRevenue > 0
                    ? round(($selectedDateGrossProfit / $selectedDateRevenue) * 100, 1)
                    : 0.0;
                $monthlyGrossProfitMargin = $monthlyRevenue > 0
                    ? round(($monthlyGrossProfit / $monthlyRevenue) * 100, 1)
                    : 0.0;
                $grossProfitMargin = $monthlyGrossProfitMargin;

                // Công nợ khách hàng (AR) qua SQL Aggregate trực tiếp (leftJoinSub)
                $paidPaymentsSub = DB::table('payments')
                    ->where('status', 'paid')
                    ->whereIn(
                        'repair_order_id',
                        (clone $baseQuery)
                            ->whereIn('repair_orders.status', ['ready_for_return', 'waiting_pickup', 'completed'])
                            ->select('repair_orders.id')
                    )
                    ->select('repair_order_id', DB::raw('SUM(amount) as paid_sum'))
                    ->groupBy('repair_order_id');

                $accountsReceivable = (float) (clone $baseQuery)
                    ->whereIn('repair_orders.status', ['ready_for_return', 'waiting_pickup', 'completed'])
                    ->leftJoinSub($paidPaymentsSub, 'paid_payments', function ($join) {
                        $join->on('repair_orders.id', '=', 'paid_payments.repair_order_id');
                    })
                    ->selectRaw('COALESCE(SUM(CASE WHEN (repair_orders.total_price - COALESCE(paid_payments.paid_sum, 0)) > 0 THEN (repair_orders.total_price - COALESCE(paid_payments.paid_sum, 0)) ELSE 0 END), 0) as total_ar')
                    ->value('total_ar');

                // Tổng nợ NCC (Accounts Payable)
                $supplierQuery = \App\Models\Supplier::where('is_active', true);
                if ($user && $user->tenant_id && $user->role !== 'super_admin') {
                    $supplierQuery->where('tenant_id', $user->tenant_id);
                }
                $accountsPayable = (float) $supplierQuery->sum('debt_balance');

                // Biểu đồ doanh thu chuỗi ngày gần nhất + Doanh thu hôm nay
                $startDate = $today->copy()->subDays($daysCount - 1)->startOfDay();
                $endDate = $todayEnd;

                $dailyStats = (clone $baseQuery)
                    ->where('repair_orders.status', 'completed')
                    ->where(function ($q) use ($startDate, $endDate) {
                        $q->whereBetween('repair_orders.handed_over_at', [$startDate, $endDate])
                          ->orWhere(function ($sq) use ($startDate, $endDate) {
                              $sq->whereNull('repair_orders.handed_over_at')
                                 ->whereBetween('repair_orders.updated_at', [$startDate, $endDate]);
                          });
                    })
                    ->selectRaw("DATE(COALESCE(repair_orders.handed_over_at, repair_orders.updated_at)) as day_date, COUNT(*) as order_count, SUM(repair_orders.total_price) as total_revenue")
                    ->groupBy('day_date')
                    ->get()
                    ->keyBy('day_date');

                $dailyRevenue = (float) ($dailyStats->get($today->toDateString())?->total_revenue ?? 0);
                $dailyRevenueFormatted = $this->formatCurrencyShort($dailyRevenue);

                $dayNames = [
                    0 => 'CN',
                    1 => 'T2',
                    2 => 'T3',
                    3 => 'T4',
                    4 => 'T5',
                    5 => 'T6',
                    6 => 'T7',
                ];

                for ($i = $daysCount - 1; $i >= 0; $i--) {
                    $date = $today->copy()->subDays($i);
                    $dateStr = $date->toDateString();
                    $dayOfWeek = $date->dayOfWeek;
                    $label = $dayNames[$dayOfWeek] ?? ('T' . ($dayOfWeek + 1));

                    $stat = $dailyStats->get($dateStr);

                    $revenueChart[] = [
                        'date'             => $dateStr,
                        'label'            => $label,
                        'revenue'          => (float) ($stat?->total_revenue ?? 0),
                        'completed_orders' => (int) ($stat?->order_count ?? 0),
                    ];
                }

                $financialMetrics = [
                    'daily_revenue'                                => $dailyRevenue,
                    'daily_revenue_formatted'                      => $dailyRevenueFormatted,
                    'selected_date_revenue'                        => $selectedDateRevenue,
                    'selected_date_revenue_formatted'              => $selectedDateRevenueFormatted,
                    'monthly_revenue'                              => $monthlyRevenue,
                    'monthly_revenue_formatted'                    => $monthlyRevenueFormatted,
                    'monthly_total_revenue'                        => $monthlyTotalRevenue,
                    'monthly_total_revenue_formatted'              => $this->formatCurrency($monthlyTotalRevenue),
                    'monthly_revenue_full_formatted'               => $this->formatCurrency($monthlyTotalRevenue),
                    'monthly_collected_amount'                     => $monthlyCollectedAmount,
                    'monthly_collected_amount_formatted'           => $this->formatCurrency($monthlyCollectedAmount),
                    'monthly_completed_orders_count'               => $monthlyPeriodStats['completed_orders_count'],
                    'monthly_finished_orders_count'                => $monthlyPeriodStats['finished_orders_count'],
                    'monthly_uncollected_amount'                   => $monthlyUncollectedAmount,
                    'monthly_uncollected_amount_formatted'         => $this->formatCurrency($monthlyUncollectedAmount),
                    'monthly_uncollected_orders_count'             => $monthlyPeriodStats['uncollected_orders_count'],
                    'monthly_ready_for_pickup_orders_count'        => $monthlyPeriodStats['ready_for_pickup_orders_count'],
                    'monthly_in_workshop_orders_count'             => $monthlyPeriodStats['in_workshop_orders_count'],
                    'monthly_ready_for_pickup_amount'              => $monthlyPeriodStats['ready_for_pickup_amount'],
                    'monthly_in_workshop_amount'                   => $monthlyPeriodStats['in_workshop_amount'],
                    'selected_date_total_revenue'                  => $selectedDateTotalRevenue,
                    'selected_date_total_revenue_formatted'        => $this->formatCurrency($selectedDateTotalRevenue),
                    'selected_date_revenue_full_formatted'         => $this->formatCurrency($selectedDateTotalRevenue),
                    'selected_date_collected_amount'               => $selectedDateCollectedAmount,
                    'selected_date_collected_amount_formatted'     => $this->formatCurrency($selectedDateCollectedAmount),
                    'selected_date_completed_orders_count'         => $selectedDatePeriodStats['completed_orders_count'],
                    'selected_date_finished_orders_count'          => $selectedDatePeriodStats['finished_orders_count'],
                    'selected_date_uncollected_amount'             => $selectedDateUncollectedAmount,
                    'selected_date_uncollected_amount_formatted'   => $this->formatCurrency($selectedDateUncollectedAmount),
                    'selected_date_uncollected_orders_count'       => $selectedDatePeriodStats['uncollected_orders_count'],
                    'selected_date_ready_for_pickup_orders_count'  => $selectedDatePeriodStats['ready_for_pickup_orders_count'],
                    'selected_date_in_workshop_orders_count'       => $selectedDatePeriodStats['in_workshop_orders_count'],
                    'selected_date_ready_for_pickup_amount'        => $selectedDatePeriodStats['ready_for_pickup_amount'],
                    'selected_date_in_workshop_amount'             => $selectedDatePeriodStats['in_workshop_amount'],
                    'selected_date_cogs'                           => $selectedDateCogs,
                    'selected_date_cogs_formatted'                 => $this->formatCurrencyShort($selectedDateCogs),
                    'monthly_cogs'                                 => $monthlyCogs,
                    'monthly_cogs_formatted'                       => $this->formatCurrencyShort($monthlyCogs),
                    'selected_date_gross_profit'                   => $selectedDateGrossProfit,
                    'selected_date_gross_profit_formatted'         => $this->formatCurrencyShort($selectedDateGrossProfit),
                    'selected_date_gross_profit_margin'            => $selectedDateGrossProfitMargin,
                    'monthly_gross_profit'                         => $monthlyGrossProfit,
                    'monthly_gross_profit_formatted'               => $this->formatCurrencyShort($monthlyGrossProfit),
                    'monthly_gross_profit_margin'                  => $monthlyGrossProfitMargin,
                    'gross_profit_margin'                          => $grossProfitMargin,
                    'accounts_receivable'                          => $accountsReceivable,
                    'accounts_receivable_formatted'                => $this->formatCurrencyShort($accountsReceivable),
                    'accounts_payable'                             => $accountsPayable,
                    'accounts_payable_formatted'                   => $this->formatCurrencyShort($accountsPayable),
                    'period_reconciliation'                        => $periodReconciliation,
                    'period_operational_summary'                   => $periodOperationalSummary,
                    'period_workload_by_status'                    => $periodWorkloadByStatus,
                    'revenue_chart'                                => $revenueChart,
                ];
            }

            // 3. Tỷ lệ hoàn tất & bảo hành
            $completionRate = $totalOrders > 0
                ? round(($completedOrders / $totalOrders) * 100, 1)
                : 0.0;

            $warrantyRate = $completedOrders > 0
                ? round(($warrantyClaimsCount / $completedOrders) * 100, 1)
                : 0.0;

            $waitingPickupOrders = $readyForPickupCount;

            $workloadByStatus = [
                'inspecting'       => $statusDistribution['inspecting'] ?? 0,
                'waiting_approval' => $statusDistribution['waiting_approval'] ?? 0,
                'in_repair'        => ($statusDistribution['in_repair'] ?? 0)
                                    + ($statusDistribution['assigned'] ?? 0)
                                    + ($statusDistribution['waiting_tech'] ?? 0),
                'waiting_parts'    => max((int) ($statusDistribution['waiting_parts'] ?? 0), $waitingPartsOrders),
                'waiting_qc'       => ($statusDistribution['waiting_qc'] ?? 0)
                                    + ($statusDistribution['rework_needed'] ?? 0),
                'ready_for_return' => ($statusDistribution['ready_for_return'] ?? 0)
                                    + ($statusDistribution['waiting_pickup'] ?? 0),
            ];

            $operationalSummary = [
                'active_orders'         => $activeOrders,
                'waiting_pickup_orders' => $waitingPickupOrders,
                'waiting_parts_orders'  => $waitingPartsOrders,
                'overdue_orders'        => $overdueOrdersCount,
            ];

            // 4. Actionable Tasks: truy vấn có giới hạn LIMIT($actionableLimit) cho từng tab (mặc định 15)
            $actionableBase = function () use ($baseQuery): Builder {
                return (clone $baseQuery)
                    ->leftJoin('customers', 'repair_orders.customer_id', '=', 'customers.id')
                    ->leftJoin('users as tech', 'repair_orders.technician_id', '=', 'tech.id')
                    ->leftJoin('device_models as dm', 'repair_orders.device_model_id', '=', 'dm.id')
                    ->select([
                        'repair_orders.id',
                        'repair_orders.order_code',
                        'repair_orders.status',
                        'repair_orders.special_parts_status',
                        'repair_orders.total_price',
                        'repair_orders.initial_price',
                        'repair_orders.issue_description',
                        'repair_orders.repair_completed_at',
                        'repair_orders.qc_passed_at',
                        'repair_orders.created_at',
                        'repair_orders.updated_at',
                        DB::raw('customers.name as joined_customer_name'),
                        DB::raw('customers.phone as joined_customer_phone'),
                        DB::raw('tech.name as joined_technician_name'),
                        DB::raw('dm.name as joined_device_name'),
                    ]);
            };

            $overdueCount = $overdueOrdersCount;
            $overdueOrders = $overdueCount === 0
                ? []
                : $actionableBase()
                    ->whereNotIn('repair_orders.status', ['completed', 'cancelled', 'rejected', 'ready_for_return', 'waiting_pickup'])
                    ->whereNotNull('repair_orders.created_at')
                    ->where('repair_orders.created_at', '<=', $twentyFourHoursAgo)
                    ->orderBy('repair_orders.created_at', 'asc')
                    ->limit($actionableLimit)
                    ->get()
                    ->map(function (RepairOrder $order) use ($tz, $nowCarbon) {
                        $hoursOverdue = max(0, (int) Carbon::parse($order->created_at, $tz)->diffInHours($nowCarbon));
                        return [
                            'id'                => $order->id,
                            'order_code'        => $order->order_code,
                            'customer_name'     => $order->joined_customer_name ?? 'Khách vãng lai',
                            'customer_phone'    => $order->joined_customer_phone ?? '',
                            'device_model'      => $order->joined_device_name ?? 'Thiết bị',
                            'technician_name'   => $order->joined_technician_name ?? 'Chưa phân công',
                            'created_at'        => $order->created_at?->toIso8601String(),
                            'hours_overdue'     => $hoursOverdue,
                            'status'            => $order->status,
                            'issue_description' => $order->issue_description ?? '',
                            'total_price'       => RepairOrder::normalizeVndAmount($order->total_price ?? 0),
                        ];
                    })
                    ->values()
                    ->all();

            $waitingApprovalCount = (int) ($statusDistribution['waiting_approval'] ?? 0);
            $waitingApprovalOrders = $waitingApprovalCount === 0
                ? []
                : $actionableBase()
                    ->whereIn('repair_orders.status', ['waiting_approval', 'quote_pending'])
                    ->orderByDesc('repair_orders.updated_at')
                    ->orderByDesc('repair_orders.id')
                    ->limit($actionableLimit)
                    ->get()
                    ->map(function (RepairOrder $order) use ($tz, $nowCarbon) {
                        $hoursPending = max(0, (int) Carbon::parse($order->updated_at ?? $order->created_at, $tz)->diffInHours($nowCarbon));
                        $rawPrice = (float) ($order->total_price ?? 0) > 1 ? $order->total_price : ($order->initial_price ?? 0);
                        return [
                            'id'                => $order->id,
                            'order_code'        => $order->order_code,
                            'customer_name'     => $order->joined_customer_name ?? 'Khách vãng lai',
                            'customer_phone'    => $order->joined_customer_phone ?? '',
                            'device_model'      => $order->joined_device_name ?? 'Thiết bị',
                            'technician_name'   => $order->joined_technician_name ?? 'Chưa phân công',
                            'total_price'       => RepairOrder::normalizeVndAmount($rawPrice),
                            'issue_description' => $order->issue_description ?? '',
                            'hours_pending'     => $hoursPending,
                            'status'            => $order->status,
                            'created_at'        => $order->created_at?->toIso8601String(),
                        ];
                    })
                    ->values()
                    ->all();

            $waitingPartsList = $waitingPartsOrders === 0
                ? []
                : $actionableBase()
                    ->whereNotIn('repair_orders.status', ['completed', 'cancelled', 'rejected'])
                    ->where(function ($q) {
                        $q->where('repair_orders.status', 'waiting_parts')
                          ->orWhere('repair_orders.special_parts_status', 'pending');
                    })
                    ->orderByDesc('repair_orders.updated_at')
                    ->orderByDesc('repair_orders.id')
                    ->limit($actionableLimit)
                    ->get()
                    ->map(function (RepairOrder $order) use ($tz, $nowCarbon) {
                        $hoursWaiting = max(0, (int) Carbon::parse($order->updated_at ?? $order->created_at, $tz)->diffInHours($nowCarbon));
                        $rawPrice = (float) ($order->total_price ?? 0) > 1 ? $order->total_price : ($order->initial_price ?? 0);
                        return [
                            'id'                => $order->id,
                            'order_code'        => $order->order_code,
                            'customer_name'     => $order->joined_customer_name ?? 'Khách vãng lai',
                            'customer_phone'    => $order->joined_customer_phone ?? '',
                            'device_model'      => $order->joined_device_name ?? 'Thiết bị',
                            'technician_name'   => $order->joined_technician_name ?? 'Chưa phân công',
                            'total_price'       => RepairOrder::normalizeVndAmount($rawPrice),
                            'issue_description' => $order->issue_description ?? '',
                            'hours_waiting'     => $hoursWaiting,
                            'status'            => $order->status,
                            'created_at'        => $order->created_at?->toIso8601String(),
                        ];
                    })
                    ->values()
                    ->all();

            $waitingQcCount = (int) ($statusDistribution['waiting_qc'] ?? 0);
            $waitingQcOrders = $waitingQcCount === 0
                ? []
                : $actionableBase()
                    ->whereIn('repair_orders.status', ['waiting_qc', 'qc_pending', 'qc_inspecting'])
                    ->orderByRaw('CASE WHEN repair_orders.repair_completed_at IS NULL THEN 1 ELSE 0 END ASC, repair_orders.repair_completed_at ASC')
                    ->limit($actionableLimit)
                    ->get()
                    ->map(function (RepairOrder $order) use ($tz, $nowCarbon) {
                        $refTime = $order->repair_completed_at ?? $order->updated_at ?? $order->created_at;
                        $hoursWaiting = max(0, (int) Carbon::parse($refTime, $tz)->diffInHours($nowCarbon));
                        return [
                            'id'                  => $order->id,
                            'order_code'          => $order->order_code,
                            'customer_name'       => $order->joined_customer_name ?? 'Khách vãng lai',
                            'customer_phone'      => $order->joined_customer_phone ?? '',
                            'device_model'        => $order->joined_device_name ?? 'Thiết bị',
                            'technician_name'     => $order->joined_technician_name ?? 'Chưa phân công',
                            'repair_completed_at' => $order->repair_completed_at ? Carbon::parse($order->repair_completed_at)->toIso8601String() : null,
                            'hours_waiting'       => $hoursWaiting,
                            'status'              => $order->status,
                            'issue_description'   => $order->issue_description ?? '',
                            'total_price'         => RepairOrder::normalizeVndAmount($order->total_price ?? 0),
                        ];
                    })
                    ->values()
                    ->all();

            $waitingPickupCount = $waitingPickupOrders;
            $waitingPickupList = $waitingPickupCount === 0
                ? []
                : $actionableBase()
                    ->whereIn('repair_orders.status', ['waiting_pickup', 'ready_for_return'])
                    ->orderByRaw('CASE WHEN repair_orders.qc_passed_at IS NULL THEN 1 ELSE 0 END ASC, repair_orders.qc_passed_at ASC')
                    ->limit($actionableLimit)
                    ->get()
                    ->map(function (RepairOrder $order) {
                        return [
                            'id'                => $order->id,
                            'order_code'        => $order->order_code,
                            'customer_name'     => $order->joined_customer_name ?? 'Khách vãng lai',
                            'customer_phone'    => $order->joined_customer_phone ?? '',
                            'device_model'      => $order->joined_device_name ?? 'Thiết bị',
                            'technician_name'   => $order->joined_technician_name ?? 'Chưa phân công',
                            'total_price'       => RepairOrder::normalizeVndAmount($order->total_price ?? 0),
                            'status'            => $order->status,
                            'issue_description' => $order->issue_description ?? '',
                        ];
                    })
                    ->values()
                    ->all();

            $partsQuery = Part::query();
            if ($user && $user->tenant_id) {
                $partsQuery->where('tenant_id', $user->tenant_id);
            }
            $lowStockQuery = $partsQuery->whereColumn('stock_quantity', '<=', 'min_stock_alert');
            $lowStockPartsCollection = (clone $lowStockQuery)
                ->select(['id', 'sku', 'name', 'stock_quantity', 'min_stock_alert', 'category', 'storage_location', 'unit'])
                ->orderBy('stock_quantity', 'asc')
                ->limit($actionableLimit)
                ->get();
            $lowStockCount = $lowStockPartsCollection->count() < $actionableLimit
                ? $lowStockPartsCollection->count()
                : (clone $lowStockQuery)->count();
            $lowStockParts = $lowStockPartsCollection
                ->map(function (Part $part) {
                    return [
                        'id'               => $part->id,
                        'sku'              => $part->sku,
                        'name'             => $part->name,
                        'stock_quantity'   => (int) $part->stock_quantity,
                        'min_stock_alert'  => (int) $part->min_stock_alert,
                        'category'         => $part->category,
                        'storage_location' => $part->storage_location,
                        'unit'             => $part->unit ?? 'cái',
                    ];
                })
                ->values()
                ->all();

            $actionableTasks = [
                'overdue'          => $overdueOrders,
                'waiting_approval' => $waitingApprovalOrders,
                'waiting_parts'    => $waitingPartsList,
                'waiting_qc'       => $waitingQcOrders,
                'waiting_pickup'   => $waitingPickupList,
                'low_stock_parts'  => $lowStockParts,
                'counts'           => [
                    'overdue'          => $overdueCount,
                    'waiting_approval' => $waitingApprovalCount,
                    'waiting_parts'    => $waitingPartsOrders,
                    'waiting_qc'       => $waitingQcCount,
                    'waiting_pickup'   => $waitingPickupCount,
                    'low_stock'        => $lowStockCount,
                    'total'            => $overdueCount + $waitingQcCount + $waitingPickupCount,
                ],
                'limit'            => $actionableLimit,
            ];

            $payload = [
                'active_orders'                  => $activeOrders,
                'intake_today'                   => $intakeToday,
                'today_orders'                   => $intakeToday,
                'selected_date'                  => $targetDateStr,
                'from_date'                      => $fromDateStr,
                'to_date'                        => $toDateStr,
                'selected_date_completed_orders' => $selectedDateCompletedOrders,
                'reconciliation'                 => $reconciliation,
                'completion_rate'                => $completionRate,
                'warranty_rate'                  => $warrantyRate,
                'warranty_claims_count'          => $warrantyClaimsCount,
                'total_orders'                   => $totalOrders,
                'completed_orders'               => $completedOrders,
                'status_distribution'            => $statusDistribution,
                'workload_by_status'             => $workloadByStatus,
                'operational_summary'            => $operationalSummary,
                'actionable_tasks'               => $actionableTasks,
            ];

            if ($isAdmin) {
                $payload = array_merge($payload, $financialMetrics);
            }

            return $payload;
        });

        return $this->success($responsePayload, 'Lấy số liệu tổng quan KPI thành công.');
    }

    /**
     * Chi tiết phân rã đơn hàng doanh thu & công nợ có phân trang (lazy-load cho modal & xuất Excel).
     * Chỉ dành cho Admin & Super Admin.
     */
    public function ordersBreakdown(Request $request): JsonResponse
    {
        $user = $request->user();
        $isAdmin = $user && in_array($user->role, ['admin', 'super_admin'], true);
        if (! $isAdmin) {
            return $this->failure('Bạn không có quyền xem chi tiết doanh thu và công nợ.', 403);
        }

        $branchId = $request->input('branch_id');
        $tz = 'Asia/Ho_Chi_Minh';
        $range = $this->resolveDateRange($request, $tz);

        $periodRaw = strtolower((string) $request->input('period', $request->input('scope', 'day')));
        $period = in_array($periodRaw, ['month', 'monthly'], true) ? 'month' : 'day';

        $periodStart = $period === 'month' ? $range['start_of_month'] : $range['from_date_start'];
        $periodEnd = $period === 'month' ? $range['end_of_month'] : $range['to_date_end'];
        $summaryFromDate = $period === 'month' ? $range['start_of_month']->toDateString() : $range['from_date_str'];
        $summaryToDate = $period === 'month' ? $range['end_of_month']->toDateString() : $range['to_date_str'];

        $baseQuery = RepairOrder::query();
        if ($branchId && $branchId !== 'all') {
            $baseQuery->where('repair_orders.branch_id', $branchId);
        }

        // Tổng hợp summary cho toàn kỳ bằng SQL thuần
        $periodStats = $this->aggregatePeriodFinancials($baseQuery, $periodStart, $periodEnd);

        // Chuẩn bị subquery thanh toán đã thu cho kỳ đang xem
        $paidPaymentsSub = $this->buildPaidPaymentsSubquery($baseQuery, $periodStart, $periodEnd);

        $rawOrderTotalExpr = 'CASE WHEN COALESCE(repair_orders.total_price, 0) > 1 THEN COALESCE(repair_orders.total_price, 0) ELSE COALESCE(repair_orders.initial_price, 0) END';
        $orderTotalExpr = $this->normalizeVndSqlExpr($rawOrderTotalExpr);
        $paidSumExpr = 'COALESCE(pp.paid_sum, 0)';
        $cashSumExpr = 'COALESCE(pp.cash_sum, 0)';
        $transferSumExpr = 'COALESCE(pp.transfer_sum, 0)';
        $effectiveTotalExpr = "CASE WHEN repair_orders.status = 'completed' AND {$paidSumExpr} > 0 THEN {$paidSumExpr} ELSE ({$orderTotalExpr}) END";
        $collectedExpr = $paidSumExpr;
        $uncollectedExpr = "CASE WHEN repair_orders.status = 'completed' THEN (CASE WHEN {$paidSumExpr} > 0 THEN 0 ELSE ({$orderTotalExpr}) END) ELSE (CASE WHEN (({$orderTotalExpr}) - {$paidSumExpr}) > 0 THEN (({$orderTotalExpr}) - {$paidSumExpr}) ELSE 0 END) END";

        $listQuery = (clone $baseQuery)
            ->leftJoinSub($paidPaymentsSub, 'pp', function ($join) {
                $join->on('repair_orders.id', '=', 'pp.repair_order_id');
            })
            ->leftJoin('customers', 'repair_orders.customer_id', '=', 'customers.id')
            ->leftJoin('device_models as dm', 'repair_orders.device_model_id', '=', 'dm.id')
            ->leftJoin('branches', 'repair_orders.branch_id', '=', 'branches.id')
            ->leftJoin('users as tech_users', 'repair_orders.technician_id', '=', 'tech_users.id')
            ->whereNotIn('repair_orders.status', ['cancelled', 'rejected'])
            ->whereBetween('repair_orders.created_at', [$periodStart, $periodEnd]);

        $bucket = strtolower((string) $request->input('bucket', $request->input('category', $request->input('filter', 'all'))));
        switch ($bucket) {
            case 'collected':
                $listQuery->where('repair_orders.status', 'completed')
                    ->whereRaw("({$uncollectedExpr}) <= 0");
                break;
            case 'uncollected':
                $listQuery->where(function ($q) use ($uncollectedExpr) {
                    $q->where('repair_orders.status', '!=', 'completed')
                      ->orWhereRaw("({$uncollectedExpr}) > 0");
                });
                break;
            case 'ready_for_pickup':
                $listQuery->whereIn('repair_orders.status', ['ready_for_return', 'waiting_pickup']);
                break;
            case 'in_workshop':
                $listQuery->whereNotIn('repair_orders.status', ['completed', 'ready_for_return', 'waiting_pickup']);
                break;
            case 'completed':
                $listQuery->where('repair_orders.status', 'completed');
                break;
            case 'unpaid_completed':
                $listQuery->where('repair_orders.status', 'completed')
                    ->whereRaw("{$paidSumExpr} <= 0");
                break;
            default:
                break;
        }

        $statusFilter = $request->input('status');
        if ($statusFilter && $statusFilter !== 'all') {
            $listQuery->where('repair_orders.status', $statusFilter);
        }

        $search = trim((string) $request->input('q', $request->input('search', '')));
        if ($search !== '') {
            $like = '%' . $search . '%';
            $listQuery->where(function ($q) use ($like) {
                $q->where('repair_orders.order_code', 'like', $like)
                  ->orWhere('customers.name', 'like', $like)
                  ->orWhere('customers.phone', 'like', $like)
                  ->orWhere('dm.name', 'like', $like)
                  ->orWhere('repair_orders.serial_number', 'like', $like);
            });
        }

        $sortBy = strtolower((string) $request->input('sort_by', 'created_at'));
        $sortDir = strtolower((string) $request->input('sort_dir', 'desc')) === 'asc' ? 'asc' : 'desc';

        switch ($sortBy) {
            case 'customer':
                $listQuery->orderBy('customers.name', $sortDir)->orderByDesc('repair_orders.id');
                break;
            case 'order':
                $listQuery->orderBy('repair_orders.order_code', $sortDir)->orderByDesc('repair_orders.id');
                break;
            case 'total':
                $listQuery->orderByRaw("({$effectiveTotalExpr}) {$sortDir}")->orderByDesc('repair_orders.id');
                break;
            case 'collected':
                $listQuery->orderByRaw("({$collectedExpr}) {$sortDir}")->orderByDesc('repair_orders.id');
                break;
            case 'uncollected':
                $listQuery->orderByRaw("({$uncollectedExpr}) {$sortDir}")->orderByDesc('repair_orders.id');
                break;
            case 'created_at':
            default:
                $listQuery->orderBy('repair_orders.created_at', $sortDir)->orderByDesc('repair_orders.id');
                break;
        }

        $listQuery->select([
            'repair_orders.id',
            'repair_orders.tenant_id',
            'repair_orders.branch_id',
            'repair_orders.order_code',
            'repair_orders.customer_id',
            'repair_orders.device_model_id',
            'repair_orders.status',
            'repair_orders.special_parts_status',
            'repair_orders.total_price',
            'repair_orders.initial_price',
            'repair_orders.handed_over_at',
            'repair_orders.qc_passed_at',
            'repair_orders.repair_completed_at',
            'repair_orders.created_at',
            'repair_orders.updated_at',
            'repair_orders.intake_batch_code',
            'repair_orders.order_type',
            'repair_orders.serial_number',
            'repair_orders.accessories',
            'repair_orders.issue_description',
            'repair_orders.shipping_address',
            'repair_orders.additional_services',
            'repair_orders.repair_note',
            'repair_orders.parts_used_summary',
            'repair_orders.parts_needed',
            DB::raw('customers.name as joined_customer_name'),
            DB::raw('customers.phone as joined_customer_phone'),
            DB::raw('customers.orders_count as joined_customer_orders_count'),
            DB::raw('customers.email as joined_customer_email'),
            DB::raw('customers.address as joined_customer_address'),
            DB::raw('customers.customer_type as joined_customer_type'),
            DB::raw('customers.source as joined_customer_source'),
            DB::raw('customers.notes as joined_customer_notes'),
            DB::raw('dm.name as joined_device_name'),
            DB::raw('dm.model_code as joined_model_code'),
            DB::raw('dm.category as joined_device_category'),
            DB::raw('branches.name as joined_branch_name'),
            DB::raw('tech_users.name as joined_technician_name'),
            DB::raw("({$paidSumExpr}) as computed_paid_sum"),
            DB::raw("({$cashSumExpr}) as computed_cash_sum"),
            DB::raw("({$transferSumExpr}) as computed_transfer_sum"),
        ]);

        // Phân trang: mặc định 15, kẹp [1, 100]; opt-in per_page=all / all=true trần 1000 cho xuất Excel
        $perPageRaw = $request->input('per_page');
        $isAllRequested = $perPageRaw === 'all' || $request->boolean('all');
        if ($isAllRequested) {
            $perPage = 1000;
        } elseif ($perPageRaw !== null && is_numeric($perPageRaw)) {
            $perPage = max(1, min(100, (int) $perPageRaw));
        } else {
            $perPage = 15;
        }

        $paginator = $listQuery->paginate($perPage);

        $pageOrders = collect($paginator->items());
        $pageCustomerIds = $pageOrders->pluck('customer_id')->filter()->unique()->values()->all();
        $periodCustomerCounts = [];
        if (! empty($pageCustomerIds)) {
            $periodCustomerCounts = (clone $baseQuery)
                ->whereIn('repair_orders.customer_id', $pageCustomerIds)
                ->whereNotIn('repair_orders.status', ['cancelled', 'rejected'])
                ->whereBetween('repair_orders.created_at', [$periodStart, $periodEnd])
                ->select('repair_orders.customer_id', DB::raw('COUNT(*) as cnt'))
                ->groupBy('repair_orders.customer_id')
                ->pluck('cnt', 'customer_id')
                ->all();
        }

        $mappedItems = $pageOrders->map(function (RepairOrder $order) use ($periodCustomerCounts): array {
            $rawTotal = (float) ($order->total_price > 1 ? $order->total_price : ($order->initial_price ?? 0));
            $orderTotal = RepairOrder::normalizeVndAmount($rawTotal);
            $paidSum = (float) ($order->computed_paid_sum ?? 0);
            $orderCash = (float) ($order->computed_cash_sum ?? 0);
            $orderTransfer = (float) ($order->computed_transfer_sum ?? 0);

            if ($order->status === 'completed') {
                if ($paidSum > 0) {
                    $orderCollected = $paidSum;
                    $orderUncollected = 0.0;
                    $effectiveOrderTotal = $orderCollected;
                } else {
                    $orderCollected = 0.0;
                    $orderCash = 0.0;
                    $orderUncollected = $orderTotal;
                    $effectiveOrderTotal = $orderTotal;
                }
            } else {
                $orderCollected = $paidSum;
                $orderUncollected = max(0.0, $orderTotal - $orderCollected);
                $effectiveOrderTotal = $orderTotal;
            }

            $customerOrdersCount = max(
                (int) ($order->joined_customer_orders_count ?? 0),
                (int) ($periodCustomerCounts[$order->customer_id] ?? 0),
                1
            );

            $completedAtIso = ($order->status === 'completed'
                ? ($order->handed_over_at ?? $order->updated_at)
                : ($order->qc_passed_at ?? $order->repair_completed_at ?? $order->created_at ?? $order->updated_at)
            )?->toIso8601String();

            return [
                'id'                           => $order->id,
                'order_code'                   => $order->order_code,
                'customer_id'                  => $order->customer_id,
                'customer_name'                => $order->joined_customer_name ?? $order->customer_name ?? 'Khách lẻ',
                'customer_phone'               => $order->joined_customer_phone ?? $order->customer_phone ?? '',
                'customer_email'               => $order->joined_customer_email ?? null,
                'customer_address'             => $order->joined_customer_address ?? null,
                'customer_type'                => $order->joined_customer_type ?? null,
                'customer_source'              => $order->joined_customer_source ?? null,
                'customer_notes'               => $order->joined_customer_notes ?? null,
                'customer_orders_count'        => $customerOrdersCount,
                'shipping_address'             => $order->shipping_address ?? null,
                'intake_batch_code'            => $order->intake_batch_code ?? null,
                'order_type'                   => $order->order_type ?? 'in_store',
                'device_name'                  => $order->joined_device_name ?? $order->device_name ?? 'Thiết bị',
                'device_category'              => $order->joined_device_category ?? null,
                'model_code'                   => $order->joined_model_code ?? null,
                'serial_number'                => $order->serial_number ?? null,
                'accessories'                  => $order->accessories ?? null,
                'issue_description'            => $order->issue_description ?? null,
                'additional_services'          => is_array($order->additional_services) ? $order->additional_services : (is_string($order->additional_services) ? (json_decode($order->additional_services, true) ?? []) : []),
                'repair_note'                  => $order->repair_note ?? null,
                'parts_used_summary'           => $order->parts_used_summary ?? null,
                'parts_needed'                 => $order->parts_needed ?? null,
                'technician_name'              => $order->joined_technician_name ?? null,
                'branch_name'                  => $order->joined_branch_name ?? null,
                'status'                       => $order->status,
                'total_price'                  => $effectiveOrderTotal,
                'total_price_formatted'        => $this->formatCurrency($effectiveOrderTotal),
                'collected_amount'             => $orderCollected,
                'collected_amount_formatted'   => $this->formatCurrency($orderCollected),
                'cash_amount'                  => $orderCash,
                'transfer_amount'              => $orderTransfer,
                'uncollected_amount'           => $orderUncollected,
                'uncollected_amount_formatted' => $this->formatCurrency($orderUncollected),
                'created_at'                   => $order->created_at?->toIso8601String(),
                'handed_over_at'               => $order->handed_over_at?->toIso8601String(),
                'completed_at'                 => $completedAtIso,
                'updated_at'                   => $completedAtIso,
            ];
        })->values()->all();

        $paginatedArray = $paginator->toArray();
        $paginatedArray['data'] = $mappedItems;
        $paginatedArray['summary'] = [
            'period'                        => $period,
            'from_date'                     => $summaryFromDate,
            'to_date'                       => $summaryToDate,
            'total_revenue'                 => $periodStats['total_revenue'],
            'collected_amount'              => $periodStats['collected_amount'],
            'uncollected_amount'            => $periodStats['uncollected_amount'],
            'cash_amount'                   => $periodStats['cash_amount'],
            'transfer_amount'               => $periodStats['transfer_amount'],
            'orders_count'                  => $periodStats['finished_orders_count'],
            'completed_orders_count'        => $periodStats['completed_orders_count'],
            'uncollected_orders_count'      => $periodStats['uncollected_orders_count'],
            'ready_for_pickup_orders_count' => $periodStats['ready_for_pickup_orders_count'],
            'in_workshop_orders_count'      => $periodStats['in_workshop_orders_count'],
            'ready_for_pickup_amount'       => $periodStats['ready_for_pickup_amount'],
            'in_workshop_amount'            => $periodStats['in_workshop_amount'],
        ];

        return $this->success($paginatedArray, 'Lấy chi tiết doanh thu và công nợ thành công.');
    }

    /**
     * Alias method cho GET /api/v1/kpi
     */
    public function index(Request $request): JsonResponse
    {
        return $this->dashboard($request);
    }

    /**
     * Chuẩn hóa khoảng ngày tra cứu dùng chung giữa dashboard() và ordersBreakdown().
     *
     * @return array<string, mixed>
     */
    private function resolveDateRange(Request $request, string $tz): array
    {
        $today = Carbon::today($tz);

        $parseValidDateStr = static function ($input) use ($tz): ?string {
            if ($input && is_string($input) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $input)) {
                try {
                    $parsedDate = Carbon::createFromFormat('Y-m-d', $input, $tz);
                    if ($parsedDate && $parsedDate->format('Y-m-d') === $input) {
                        return $input;
                    }
                } catch (\Throwable) {
                    return null;
                }
            }

            return null;
        };

        $targetDateStr = $parseValidDateStr($request->input('date', $request->input('target_date')));
        $fromDateStr = $parseValidDateStr($request->input('from_date', $request->input('date_from')));
        $toDateStr = $parseValidDateStr($request->input('to_date', $request->input('date_to')));

        if (! $fromDateStr && ! $toDateStr) {
            $resolvedSingleDate = $targetDateStr ?? $today->toDateString();
            $fromDateStr = $resolvedSingleDate;
            $toDateStr = $resolvedSingleDate;
            $targetDateStr = $resolvedSingleDate;
        } else {
            if (! $fromDateStr) {
                $fromDateStr = $toDateStr ?? $targetDateStr ?? $today->toDateString();
            }
            if (! $toDateStr) {
                $toDateStr = $fromDateStr;
            }
            if ($fromDateStr > $toDateStr) {
                [$fromDateStr, $toDateStr] = [$toDateStr, $fromDateStr];
            }
            if (! $targetDateStr) {
                $targetDateStr = $toDateStr;
            }
        }

        $targetDate = Carbon::parse($targetDateStr, $tz);

        return [
            'today'           => $today,
            'today_start'     => $today->copy()->startOfDay(),
            'today_end'       => $today->copy()->endOfDay(),
            'target_date_str' => $targetDateStr,
            'from_date_str'   => $fromDateStr,
            'to_date_str'     => $toDateStr,
            'from_date_start' => Carbon::parse($fromDateStr, $tz)->startOfDay(),
            'to_date_end'     => Carbon::parse($toDateStr, $tz)->endOfDay(),
            'start_of_month'  => $targetDate->copy()->startOfMonth(),
            'end_of_month'    => $targetDate->copy()->endOfMonth(),
        ];
    }

    /**
     * Biểu thức SQL tương đương RepairOrder::normalizeVndAmount (tương thích MySQL & SQLite).
     */
    private function normalizeVndSqlExpr(string $expr): string
    {
        return "CASE WHEN ({$expr}) <= 1 THEN 0 WHEN ROUND({$expr}) >= 500 THEN ROUND(({$expr}) / 1000.0) * 1000 ELSE ROUND({$expr}) END";
    }

    /**
     * Subquery tổng hợp thanh toán đã thu theo từng repair_order_id trong kỳ.
     */
    private function buildPaidPaymentsSubquery(Builder $baseQuery, Carbon $start, Carbon $end): \Illuminate\Database\Query\Builder
    {
        $normPayExpr = $this->normalizeVndSqlExpr('COALESCE(payments.amount, 0)');

        return DB::table('payments')
            ->whereIn('payments.status', ['paid', 'completed'])
            ->whereIn(
                'payments.repair_order_id',
                (clone $baseQuery)
                    ->whereNotIn('repair_orders.status', ['cancelled', 'rejected'])
                    ->whereBetween('repair_orders.created_at', [$start, $end])
                    ->select('repair_orders.id')
            )
            ->selectRaw(
                "payments.repair_order_id, " .
                "COALESCE(SUM({$normPayExpr}), 0) as paid_sum, " .
                "COALESCE(SUM(CASE WHEN payments.payment_method = 'cash' THEN ({$normPayExpr}) ELSE 0 END), 0) as cash_sum, " .
                "COALESCE(SUM(CASE WHEN payments.payment_method IN ('bank_transfer', 'transfer', 'vietqr', 'sepay') THEN ({$normPayExpr}) ELSE 0 END), 0) as transfer_sum"
            )
            ->groupBy('payments.repair_order_id');
    }

    /**
     * Tổng hợp tài chính cho 1 kỳ (tháng hoặc ngày/khoảng ngày) hoàn toàn bằng 1 câu SQL Aggregate.
     *
     * @return array<string, float|int>
     */
    private function aggregatePeriodFinancials(Builder $baseQuery, Carbon $start, Carbon $end): array
    {
        $paidPaymentsSub = $this->buildPaidPaymentsSubquery($baseQuery, $start, $end);

        $rawOrderTotalExpr = 'CASE WHEN COALESCE(repair_orders.total_price, 0) > 1 THEN COALESCE(repair_orders.total_price, 0) ELSE COALESCE(repair_orders.initial_price, 0) END';
        $orderTotalExpr = $this->normalizeVndSqlExpr($rawOrderTotalExpr);
        $paidSumExpr = 'COALESCE(pp.paid_sum, 0)';
        $cashSumExpr = 'COALESCE(pp.cash_sum, 0)';
        $transferSumExpr = 'COALESCE(pp.transfer_sum, 0)';

        $effectiveTotalExpr = "CASE WHEN repair_orders.status = 'completed' AND {$paidSumExpr} > 0 THEN {$paidSumExpr} ELSE ({$orderTotalExpr}) END";
        $collectedExpr = $paidSumExpr;
        $uncollectedExpr = "CASE WHEN repair_orders.status = 'completed' THEN (CASE WHEN {$paidSumExpr} > 0 THEN 0 ELSE ({$orderTotalExpr}) END) ELSE (CASE WHEN (({$orderTotalExpr}) - {$paidSumExpr}) > 0 THEN (({$orderTotalExpr}) - {$paidSumExpr}) ELSE 0 END) END";

        $row = (clone $baseQuery)
            ->leftJoinSub($paidPaymentsSub, 'pp', function ($join) {
                $join->on('repair_orders.id', '=', 'pp.repair_order_id');
            })
            ->whereNotIn('repair_orders.status', ['cancelled', 'rejected'])
            ->whereBetween('repair_orders.created_at', [$start, $end])
            ->selectRaw(
                "COUNT(*) as finished_orders_count, " .
                "SUM(CASE WHEN repair_orders.status = 'completed' THEN 1 ELSE 0 END) as completed_orders_count, " .
                "SUM(CASE WHEN repair_orders.status != 'completed' THEN 1 ELSE 0 END) as uncollected_orders_count, " .
                "SUM(CASE WHEN repair_orders.status IN ('ready_for_return', 'waiting_pickup') THEN 1 ELSE 0 END) as ready_for_pickup_orders_count, " .
                "SUM(CASE WHEN repair_orders.status NOT IN ('completed', 'ready_for_return', 'waiting_pickup') THEN 1 ELSE 0 END) as in_workshop_orders_count, " .
                "COALESCE(SUM({$effectiveTotalExpr}), 0) as total_revenue, " .
                "COALESCE(SUM({$collectedExpr}), 0) as collected_amount, " .
                "COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' AND {$paidSumExpr} <= 0 THEN 0 ELSE {$cashSumExpr} END), 0) as cash_amount, " .
                "COALESCE(SUM({$transferSumExpr}), 0) as transfer_amount, " .
                "COALESCE(SUM(CASE WHEN repair_orders.status = 'completed' THEN ({$effectiveTotalExpr}) ELSE 0 END), 0) as handed_over_revenue, " .
                "COALESCE(SUM(CASE WHEN repair_orders.status IN ('ready_for_return', 'waiting_pickup') THEN ({$uncollectedExpr}) ELSE 0 END), 0) as ready_for_pickup_amount, " .
                "COALESCE(SUM(CASE WHEN repair_orders.status NOT IN ('completed', 'ready_for_return', 'waiting_pickup') THEN ({$uncollectedExpr}) ELSE 0 END), 0) as in_workshop_amount"
            )
            ->first();

        $totalRevenue = (float) ($row->total_revenue ?? 0);
        $collectedAmount = (float) ($row->collected_amount ?? 0);

        return [
            'total_revenue'                 => $totalRevenue,
            'collected_amount'              => $collectedAmount,
            'uncollected_amount'            => max(0.0, $totalRevenue - $collectedAmount),
            'cash_amount'                   => (float) ($row->cash_amount ?? 0),
            'transfer_amount'               => (float) ($row->transfer_amount ?? 0),
            'completed_orders_count'        => (int) ($row->completed_orders_count ?? 0),
            'finished_orders_count'         => (int) ($row->finished_orders_count ?? 0),
            'uncollected_orders_count'      => (int) ($row->uncollected_orders_count ?? 0),
            'ready_for_pickup_orders_count' => (int) ($row->ready_for_pickup_orders_count ?? 0),
            'in_workshop_orders_count'      => (int) ($row->in_workshop_orders_count ?? 0),
            'ready_for_pickup_amount'       => (float) ($row->ready_for_pickup_amount ?? 0),
            'in_workshop_amount'            => (float) ($row->in_workshop_amount ?? 0),
            'handed_over_revenue'           => (float) ($row->handed_over_revenue ?? 0),
        ];
    }

    /**
     * Tính COGS cho các đơn hoàn tất trong kỳ qua 1 câu SQL duy nhất (ưu tiên export_repair, fallback quote_items).
     */
    private function computePeriodCogs(Builder $baseQuery, Carbon $start, Carbon $end): float
    {
        $completedIdsSub = (clone $baseQuery)
            ->where('repair_orders.status', 'completed')
            ->whereBetween('repair_orders.created_at', [$start, $end])
            ->select('repair_orders.id');

        $exportSub = DB::table('inventory_transactions as it')
            ->leftJoin('parts as p', 'it.part_id', '=', 'p.id')
            ->whereIn('it.repair_order_id', clone $completedIdsSub)
            ->where('it.transaction_type', 'export_repair')
            ->selectRaw('COALESCE(SUM(ABS(it.quantity) * COALESCE(it.unit_cost, p.cost_price, 0)), 0) as cogs');

        $quoteSub = DB::table('quote_items as qi')
            ->join('repair_quotes as rq', 'qi.quote_id', '=', 'rq.id')
            ->join('parts as p', 'qi.part_id', '=', 'p.id')
            ->whereIn('rq.repair_order_id', clone $completedIdsSub)
            ->where(function ($q) {
                $q->where('rq.status', 'approved')
                  ->orWhereNull('rq.status');
            })
            ->whereNotNull('qi.part_id')
            ->whereNotExists(function ($sub) {
                $sub->select(DB::raw(1))
                    ->from('inventory_transactions as it2')
                    ->whereColumn('it2.repair_order_id', 'rq.repair_order_id')
                    ->where('it2.transaction_type', 'export_repair');
            })
            ->selectRaw('COALESCE(SUM(qi.quantity * COALESCE(p.cost_price, 0)), 0) as cogs');

        return (float) DB::query()
            ->fromSub($exportSub->unionAll($quoteSub), 'cogs_union')
            ->selectRaw('COALESCE(SUM(cogs), 0) as total_cogs')
            ->value('total_cogs');
    }

    private function formatCurrency(float $amount): string
    {
        return number_format($amount, 0, ',', '.') . ' ₫';
    }

    private function formatCurrencyShort(float $amount): string
    {
        if (abs($amount) >= 1000000) {
            $inMillions = round($amount / 1000000, 1);
            return str_replace('.', ',', (string) $inMillions) . 'tr ₫';
        }

        return number_format($amount, 0, ',', '.') . ' ₫';
    }
}
