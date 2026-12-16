<?php

namespace Database\Seeders;

use App\Models\SystemSetting;
use Illuminate\Database\Seeder;

class SystemSettingSeeder extends Seeder
{
    public function run(): void
    {
        $settings = [
            'platform_sepay_config' => [
                'bank_code'      => 'MB',
                'bank_name'      => 'MBBank - Ngân hàng Quân Đội',
                'account_number' => '0388960848',
                'account_name'   => 'CONG TY FIXO VIET NAM',
                'account_holder' => 'CONG TY FIXO VIET NAM',
                'api_token'      => 'fixo_demo_sepay_api_token_2026',
                'webhook_secret' => 'fixo_secret_sepay_platform_2026',
                'qr_template'    => 'compact2',
                'is_connected'   => true,
            ],
            'company_info' => [
                'name'          => 'FIXO - Hệ Thống Sửa Chữa & Bảo Hành Chuyên Sâu',
                'brand_name'    => 'FIXO Repair OS',
                'hotline'       => '1900 888 999',
                'email'         => 'support@fixo.com.vn',
                'website'       => 'https://fixo.com.vn',
                'working_hours' => '08:30 - 20:30 (Thứ Hai đến Chủ Nhật)',
                'headquarters'  => '142 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP.HCM',
            ],
            'general_settings' => [
                'auto_notify_customer'       => true,
                'default_warranty_days'      => 90,
                'allow_negative_inventory'   => false,
                'require_qc_before_complete' => true,
                'enable_vietqr_auto_confirm' => true,
            ],
        ];

        foreach ($settings as $key => $value) {
            SystemSetting::set($key, $value);
        }
    }
}
