<?php

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\GoodsReceipt;
use App\Models\GoodsReceiptItem;
use App\Models\Part;
use App\Models\Supplier;
use App\Models\SupplierDebtTransaction;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

class SupplierAndGoodsReceiptSeeder extends Seeder
{
    public function run(): void
    {
        $tenant = Tenant::where('code', 'fixo-master')->first() ?? Tenant::first();
        if (! $tenant) {
            return;
        }

        $branchQ1 = Branch::withoutGlobalScopes()->where('code', 'Q1')->first();
        $branchQ3 = Branch::withoutGlobalScopes()->where('code', 'Q3')->first() ?? $branchQ1;
        $khoUser = User::withoutGlobalScopes()->where('email', 'kho.viet@fixo.com.vn')->first()
            ?? User::withoutGlobalScopes()->where('role', 'admin')->first();

        // 1. Seed Suppliers
        $suppliersData = [
            [
                'code'         => 'NCC-HG',
                'name'         => 'Tổng Kho Linh Kiện Hoàng Gia',
                'phone'        => '0988776655',
                'email'        => 'sales@linhkienhoanggia.vn',
                'address'      => '99 Huỳnh Thúc Kháng, Phường Bến Nghé, Quận 1, TP.HCM',
                'tax_code'     => '0318991234',
                'debt_balance' => 15500000.00,
                'notes'        => 'Nhà cung cấp pin và màng loa chính ngạch, công nợ gối đầu 30 ngày',
                'is_active'    => true,
            ],
            [
                'code'         => 'NCC-TAOVIET',
                'name'         => 'Công Ty TNHH Phụ Kiện Táo Việt',
                'phone'        => '0912345679',
                'email'        => 'contact@taovietparts.com',
                'address'      => '246 Lý Thường Kiệt, Phường 14, Quận 10, TP.HCM',
                'tax_code'     => '0315882345',
                'debt_balance' => 0.00,
                'notes'        => 'Chuyên cung cấp vỏ hộp sạc và linh kiện Apple Watch bóc máy',
                'is_active'    => true,
            ],
            [
                'code'         => 'NCC-MINHPHAT',
                'name'         => 'Thiết Bị Sửa Chữa & Vật Tư Minh Phát',
                'phone'        => '0933221100',
                'email'        => 'minhphat.tools@gmail.com',
                'address'      => '45 Lê Hồng Phong, Phường 2, Quận 5, TP.HCM',
                'tax_code'     => '0319445678',
                'debt_balance' => 4200000.00,
                'notes'        => 'Cung cấp hóa chất làm sạch, keo dán chuyên dụng B7000 và mũi hàn nhiệt',
                'is_active'    => true,
            ],
            [
                'code'         => 'NCC-GLOBAL',
                'name'         => 'Global Tech Components Co.',
                'phone'        => '0908889999',
                'email'        => 'support@globaltech.com',
                'address'      => '12 Tôn Thất Tùng, Phường Phạm Ngũ Lão, Quận 1, TP.HCM',
                'tax_code'     => '0317778899',
                'debt_balance' => 0.00,
                'notes'        => 'Nhập khẩu linh kiện chipset, cáp flex và IC nguồn',
                'is_active'    => true,
            ],
        ];

        $suppliers = [];
        foreach ($suppliersData as $sData) {
            $sData['tenant_id'] = $tenant->id;
            $suppliers[$sData['code']] = Supplier::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'code' => $sData['code']],
                $sData
            );
        }

        // 2. Seed Goods Receipts
        $partBatPro2 = Part::withoutGlobalScopes()->where('sku', 'BAT-APP2-01')->first();
        $partBatAp3  = Part::withoutGlobalScopes()->where('sku', 'BAT-APP3-02')->first();
        $partMesh    = Part::withoutGlobalScopes()->where('sku', 'MESH-APP-02')->first();
        $partCase    = Part::withoutGlobalScopes()->where('sku', 'CASE-APP2-04')->first();

        // Phiếu 1: Nhập kho nợ Hoàng Gia
        if (isset($suppliers['NCC-HG']) && $branchQ1) {
            $gr1 = GoodsReceipt::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'receipt_code' => 'PNK-2026-001'],
                [
                    'tenant_id'           => $tenant->id,
                    'branch_id'           => $branchQ1->id,
                    'supplier_id'         => $suppliers['NCC-HG']->id,
                    'receipt_code'        => 'PNK-2026-001',
                    'status'              => 'completed',
                    'total_amount'        => 15500000.00,
                    'discount_amount'     => 0.00,
                    'final_amount'        => 15500000.00,
                    'paid_amount'         => 0.00,
                    'debt_amount'         => 15500000.00,
                    'payment_method'      => 'debt',
                    'notes'               => 'Lô linh kiện pin & lưới lọc âm AirPods Pro 2 đầu tháng 11/2026',
                    'created_by_user_id'  => $khoUser?->id,
                    'created_at'          => Carbon::now()->subDays(5),
                    'updated_at'          => Carbon::now()->subDays(5),
                ]
            );

            if ($partBatPro2) {
                GoodsReceiptItem::updateOrCreate(
                    ['goods_receipt_id' => $gr1->id, 'part_id' => $partBatPro2->id],
                    [
                        'quantity'    => 50,
                        'unit_price'  => 180000.00,
                        'total_price' => 9000000.00,
                    ]
                );
            }

            if ($partBatAp3) {
                GoodsReceiptItem::updateOrCreate(
                    ['goods_receipt_id' => $gr1->id, 'part_id' => $partBatAp3->id],
                    [
                        'quantity'    => 30,
                        'unit_price'  => 150000.00,
                        'total_price' => 4500000.00,
                    ]
                );
            }

            if ($partMesh) {
                GoodsReceiptItem::updateOrCreate(
                    ['goods_receipt_id' => $gr1->id, 'part_id' => $partMesh->id],
                    [
                        'quantity'    => 80,
                        'unit_price'  => 25000.00,
                        'total_price' => 2000000.00,
                    ]
                );
            }

            // Ghi nhận lịch sử nợ
            SupplierDebtTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'CN-PNK-001'],
                [
                    'tenant_id'           => $tenant->id,
                    'branch_id'           => $branchQ1->id,
                    'supplier_id'         => $suppliers['NCC-HG']->id,
                    'goods_receipt_id'    => $gr1->id,
                    'transaction_code'    => 'CN-PNK-001',
                    'transaction_type'    => 'goods_receipt',
                    'amount'              => 15500000.00,
                    'debt_before'         => 0.00,
                    'debt_after'          => 15500000.00,
                    'payment_method'      => 'debt',
                    'notes'               => 'Công nợ phát sinh theo phiếu nhập PNK-2026-001',
                    'created_by_user_id'  => $khoUser?->id,
                    'created_at'          => Carbon::now()->subDays(5),
                ]
            );
        }

        // Phiếu 2: Nhập kho Táo Việt thanh toán ngay
        if (isset($suppliers['NCC-TAOVIET']) && $branchQ1) {
            $gr2 = GoodsReceipt::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'receipt_code' => 'PNK-2026-002'],
                [
                    'tenant_id'           => $tenant->id,
                    'branch_id'           => $branchQ1->id,
                    'supplier_id'         => $suppliers['NCC-TAOVIET']->id,
                    'receipt_code'        => 'PNK-2026-002',
                    'status'              => 'completed',
                    'total_amount'        => 8500000.00,
                    'discount_amount'     => 0.00,
                    'final_amount'        => 8500000.00,
                    'paid_amount'         => 8500000.00,
                    'debt_amount'         => 0.00,
                    'payment_method'      => 'bank_transfer',
                    'notes'               => 'Nhập lô hộp sạc AirPods Pro 2 Type-C (đã chuyển khoản)',
                    'created_by_user_id'  => $khoUser?->id,
                    'created_at'          => Carbon::now()->subDays(2),
                    'updated_at'          => Carbon::now()->subDays(2),
                ]
            );

            if ($partCase) {
                GoodsReceiptItem::updateOrCreate(
                    ['goods_receipt_id' => $gr2->id, 'part_id' => $partCase->id],
                    [
                        'quantity'    => 10,
                        'unit_price'  => 850000.00,
                        'total_price' => 8500000.00,
                    ]
                );
            }
        }

        // Phiếu 3: Nhập vật tư Minh Phát chi nhánh Q3
        if (isset($suppliers['NCC-MINHPHAT']) && $branchQ3) {
            $gr3 = GoodsReceipt::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'receipt_code' => 'PNK-2026-003'],
                [
                    'tenant_id'           => $tenant->id,
                    'branch_id'           => $branchQ3->id,
                    'supplier_id'         => $suppliers['NCC-MINHPHAT']->id,
                    'receipt_code'        => 'PNK-2026-003',
                    'status'              => 'completed',
                    'total_amount'        => 4200000.00,
                    'discount_amount'     => 0.00,
                    'final_amount'        => 4200000.00,
                    'paid_amount'         => 0.00,
                    'debt_amount'         => 4200000.00,
                    'payment_method'      => 'debt',
                    'notes'               => 'Vật tư keo B7000, dung dịch tẩy keo và lưới loa cho CN Q3',
                    'created_by_user_id'  => $khoUser?->id,
                    'created_at'          => Carbon::now()->subDay(),
                    'updated_at'          => Carbon::now()->subDay(),
                ]
            );

            if ($partMesh) {
                GoodsReceiptItem::updateOrCreate(
                    ['goods_receipt_id' => $gr3->id, 'part_id' => $partMesh->id],
                    [
                        'quantity'    => 168,
                        'unit_price'  => 25000.00,
                        'total_price' => 4200000.00,
                    ]
                );
            }

            SupplierDebtTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'transaction_code' => 'CN-PNK-003'],
                [
                    'tenant_id'           => $tenant->id,
                    'branch_id'           => $branchQ3->id,
                    'supplier_id'         => $suppliers['NCC-MINHPHAT']->id,
                    'goods_receipt_id'    => $gr3->id,
                    'transaction_code'    => 'CN-PNK-003',
                    'transaction_type'    => 'goods_receipt',
                    'amount'              => 4200000.00,
                    'debt_before'         => 0.00,
                    'debt_after'          => 4200000.00,
                    'payment_method'      => 'debt',
                    'notes'               => 'Công nợ vật tư sửa chữa CN Q3',
                    'created_by_user_id'  => $khoUser?->id,
                    'created_at'          => Carbon::now()->subDay(),
                ]
            );
        }
    }
}
