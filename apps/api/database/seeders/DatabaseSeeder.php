<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        $this->call([
            BranchSeeder::class,
            UserSeeder::class,
            DeviceModelSeeder::class,
            RepairServiceSeeder::class,
            PartSeeder::class,
            BranchPartSeeder::class,
            PartnerSeeder::class,
            CustomerAndOrderSeeder::class,
            ChecklistTemplateSeeder::class,
            CommonIssueSeeder::class,
            RebrandToFixoSeeder::class,
            MigrateExistingDataToMasterTenantSeeder::class,
            SubscriptionPlanSeeder::class,
        ]);

        if (app()->environment(['local', 'testing'])) {
            $this->call([
                SupplierAndGoodsReceiptSeeder::class,
                WorkShiftAndCashSeeder::class,
                ShipmentSeeder::class,
                SystemSettingSeeder::class,
            ]);
        }
    }
}
