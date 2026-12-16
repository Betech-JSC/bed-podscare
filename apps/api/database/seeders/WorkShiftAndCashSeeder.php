<?php

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\CashTransaction;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WorkShift;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

class WorkShiftAndCashSeeder extends Seeder
{
    public function run(): void
    {
        $tenant = Tenant::where('code', 'fixo-master')->first() ?? Tenant::first();
        if (! $tenant) {
            return;
        }

        $branchQ1 = Branch::withoutGlobalScopes()->where('code', 'Q1')->first();
        $branchQ3 = Branch::withoutGlobalScopes()->where('code', 'Q3')->first() ?? $branchQ1;

        $cskhLan = User::withoutGlobalScopes()->where('email', 'cskh.lan@fixo.com.vn')->first()
            ?? User::withoutGlobalScopes()->where('role', 'cskh')->first();
        $adminMinh = User::withoutGlobalScopes()->where('email', 'admin@fixo.com.vn')->first()
            ?? User::withoutGlobalScopes()->where('role', 'admin')->first();
        $ktvDuy = User::withoutGlobalScopes()->where('email', 'ktv.duy@fixo.com.vn')->first()
            ?? User::withoutGlobalScopes()->where('role', 'technician')->first();

        // 1. Ca làm việc hôm qua tại Q1 - ĐÃ ĐÓNG (Closed)
        if ($branchQ1 && $cskhLan) {
            $yesterdayOpened = Carbon::yesterday()->setHour(8)->setMinute(30);
            $yesterdayClosed = Carbon::yesterday()->setHour(20)->setMinute(45);

            $shiftClosed = WorkShift::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shift_code' => 'CA-' . Carbon::yesterday()->format('Ymd') . '-Q1-01'],
                [
                    'tenant_id'            => $tenant->id,
                    'branch_id'            => $branchQ1->id,
                    'shift_code'           => 'CA-' . Carbon::yesterday()->format('Ymd') . '-Q1-01',
                    'cashier_id'           => $cskhLan->id,
                    'opened_at'            => $yesterdayOpened,
                    'closed_at'            => $yesterdayClosed,
                    'status'               => 'closed',
                    'opening_cash'         => 2000000.00,
                    'system_cash_in'       => 3200000.00,
                    'system_cash_out'      => 450000.00,
                    'expected_cash'        => 4750000.00,
                    'actual_cash'          => 4750000.00,
                    'difference_amount'    => 0.00,
                    'carried_over_cash'    => 2000000.00,
                    'deposited_cash'       => 2750000.00,
                    'reconciliation_notes' => 'Doanh số trong ngày khớp với kiểm đếm thực tế, nộp tiền mặt 2.750.000đ về kế toán',
                    'closed_by_user_id'    => $cskhLan->id,
                ]
            );

            // Giao dịch ca hôm qua
            CashTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'TX-YEST-001'],
                [
                    'tenant_id'          => $tenant->id,
                    'branch_id'          => $branchQ1->id,
                    'shift_id'           => $shiftClosed->id,
                    'transaction_code'   => 'TX-YEST-001',
                    'type'               => 'income',
                    'category'           => 'order_payment',
                    'payment_method'     => 'cash',
                    'amount'             => 1450000.00,
                    'recipient_payer'    => 'Khách Đỗ Bích Phương',
                    'notes'              => 'Thu tiền mặt sửa tai nghe AirPods Pro 2',
                    'created_by_user_id' => $cskhLan->id,
                    'created_at'         => $yesterdayOpened->copy()->addHours(3),
                ]
            );

            CashTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'TX-YEST-002'],
                [
                    'tenant_id'          => $tenant->id,
                    'branch_id'          => $branchQ1->id,
                    'shift_id'           => $shiftClosed->id,
                    'transaction_code'   => 'TX-YEST-002',
                    'type'               => 'expense',
                    'category'           => 'operational_expense',
                    'payment_method'     => 'cash',
                    'amount'             => 450000.00,
                    'recipient_payer'    => 'Nhà sách Nguyễn Huệ',
                    'notes'              => 'Mua giấy in nhiệt A4 và hóa đơn tiếp nhận khách',
                    'created_by_user_id' => $cskhLan->id,
                    'created_at'         => $yesterdayOpened->copy()->addHours(6),
                ]
            );
        }

        // 2. Ca làm việc hôm nay tại Q1 - ĐANG MỞ (Open)
        if ($branchQ1 && $cskhLan) {
            $todayOpened = Carbon::today()->setHour(8)->setMinute(30);

            $shiftOpenQ1 = WorkShift::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shift_code' => 'CA-' . Carbon::today()->format('Ymd') . '-Q1-01'],
                [
                    'tenant_id'            => $tenant->id,
                    'branch_id'            => $branchQ1->id,
                    'shift_code'           => 'CA-' . Carbon::today()->format('Ymd') . '-Q1-01',
                    'cashier_id'           => $cskhLan->id,
                    'opened_at'            => $todayOpened,
                    'closed_at'            => null,
                    'status'               => 'open',
                    'opening_cash'         => 2000000.00,
                    'system_cash_in'       => 850000.00,
                    'system_cash_out'      => 120000.00,
                    'expected_cash'        => 2730000.00,
                    'actual_cash'          => 2730000.00,
                    'difference_amount'    => 0.00,
                    'carried_over_cash'    => 0.00,
                    'deposited_cash'       => 0.00,
                    'reconciliation_notes' => 'Ca sáng đang hoạt động bình thường',
                    'closed_by_user_id'    => null,
                ]
            );

            // Giao dịch thu trong ca hôm nay
            CashTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'TX-' . Carbon::today()->format('Ymd') . '-001'],
                [
                    'tenant_id'          => $tenant->id,
                    'branch_id'          => $branchQ1->id,
                    'shift_id'           => $shiftOpenQ1->id,
                    'transaction_code'   => 'TX-' . Carbon::today()->format('Ymd') . '-001',
                    'type'               => 'income',
                    'category'           => 'order_payment',
                    'payment_method'     => 'cash',
                    'amount'             => 450000.00,
                    'recipient_payer'    => 'Khách Nguyễn Minh Anh (FX26-00981)',
                    'notes'              => 'Thu tiền mặt sửa gói ANC AirPods',
                    'created_by_user_id' => $cskhLan->id,
                    'created_at'         => $todayOpened->copy()->addHours(1),
                ]
            );

            // Giao dịch chi trong ca hôm nay
            CashTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'TX-' . Carbon::today()->format('Ymd') . '-002'],
                [
                    'tenant_id'          => $tenant->id,
                    'branch_id'          => $branchQ1->id,
                    'shift_id'           => $shiftOpenQ1->id,
                    'transaction_code'   => 'TX-' . Carbon::today()->format('Ymd') . '-002',
                    'type'               => 'expense',
                    'category'           => 'operational_expense',
                    'payment_method'     => 'cash',
                    'amount'             => 120000.00,
                    'recipient_payer'    => 'Tiệm Cơm Tấm Ba Ghiền',
                    'notes'              => 'Phụ cấp ăn trưa ca trực CSKH/KTV',
                    'created_by_user_id' => $cskhLan->id,
                    'created_at'         => $todayOpened->copy()->addHours(4),
                ]
            );
        }

        // 3. Ca làm việc hôm nay tại Q3 - ĐANG MỞ (Open)
        if ($branchQ3 && $ktvDuy) {
            $todayOpenedQ3 = Carbon::today()->setHour(9)->setMinute(0);

            $shiftOpenQ3 = WorkShift::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shift_code' => 'CA-' . Carbon::today()->format('Ymd') . '-Q3-01'],
                [
                    'tenant_id'            => $tenant->id,
                    'branch_id'            => $branchQ3->id,
                    'shift_code'           => 'CA-' . Carbon::today()->format('Ymd') . '-Q3-01',
                    'cashier_id'           => $ktvDuy->id,
                    'opened_at'            => $todayOpenedQ3,
                    'closed_at'            => null,
                    'status'               => 'open',
                    'opening_cash'         => 1500000.00,
                    'system_cash_in'       => 480000.00,
                    'system_cash_out'      => 0.00,
                    'expected_cash'        => 1980000.00,
                    'actual_cash'          => 1980000.00,
                    'difference_amount'    => 0.00,
                    'carried_over_cash'    => 0.00,
                    'deposited_cash'       => 0.00,
                    'reconciliation_notes' => 'Ca làm việc chi nhánh Q3 mở đầu ngày',
                    'closed_by_user_id'    => null,
                ]
            );

            CashTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'TX-' . Carbon::today()->format('Ymd') . '-003'],
                [
                    'tenant_id'          => $tenant->id,
                    'branch_id'          => $branchQ3->id,
                    'shift_id'           => $shiftOpenQ3->id,
                    'transaction_code'   => 'TX-' . Carbon::today()->format('Ymd') . '-003',
                    'type'               => 'income',
                    'category'           => 'order_payment',
                    'payment_method'     => 'cash',
                    'amount'             => 480000.00,
                    'recipient_payer'    => 'Khách Trần Bảo Ngọc (FX26-00987)',
                    'notes'              => 'Thu tiền thay pin AirPods Pro tại CN Q3',
                    'created_by_user_id' => $ktvDuy->id,
                    'created_at'         => $todayOpenedQ3->copy()->addMinutes(45),
                ]
            );
        }
    }
}
