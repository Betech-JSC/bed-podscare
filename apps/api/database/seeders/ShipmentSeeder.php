<?php

namespace Database\Seeders;

use App\Models\Partner;
use App\Models\RepairOrder;
use App\Models\Shipment;
use App\Models\ShipmentProof;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

class ShipmentSeeder extends Seeder
{
    public function run(): void
    {
        $tenant = Tenant::where('code', 'fixo-master')->first() ?? Tenant::first();
        if (! $tenant) {
            return;
        }

        $cskhUser = User::withoutGlobalScopes()->where('email', 'cskh.lan@fixo.com.vn')->first()
            ?? User::withoutGlobalScopes()->where('role', 'cskh')->first();

        $partnerGhn = Partner::withoutGlobalScopes()->where('code', 'GHN')->first();
        $partnerGrab = Partner::withoutGlobalScopes()->where('code', 'GrabExpress')->first();

        // Lấy các đơn hàng đã sửa xong hoặc đã hoàn thành
        $orderDelivered = RepairOrder::withoutGlobalScopes()
            ->whereIn('status', ['completed', 'ready_for_return'])
            ->first();

        $orderShipping = RepairOrder::withoutGlobalScopes()
            ->where('id', '!=', $orderDelivered?->id)
            ->whereIn('status', ['completed', 'ready_for_return', 'in_repair'])
            ->first();

        $orderPending = RepairOrder::withoutGlobalScopes()
            ->whereNotIn('id', array_filter([$orderDelivered?->id, $orderShipping?->id]))
            ->first();

        if ($orderDelivered) {
            $shipment1 = Shipment::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shipment_code' => 'SHP-20261105-001'],
                [
                    'tenant_id'          => $tenant->id,
                    'shipment_code'      => 'SHP-20261105-001',
                    'repair_order_id'    => $orderDelivered->id,
                    'partner_id'         => $partnerGhn?->id,
                    'delivery_method'    => 'delivery',
                    'carrier_name'       => 'Giao Hàng Nhanh (GHN Express)',
                    'tracking_code'      => 'GHN261105-8899',
                    'delivery_address'   => $orderDelivered->customer?->address ?? '123 Nguyễn Trãi, Phường 2, Quận 5, TP.HCM',
                    'scheduled_at'       => Carbon::now()->subDays(2),
                    'status'             => 'delivered',
                    'notes'              => 'Giao hàng thành công tận tay khách hàng',
                    'delivered_at'       => Carbon::now()->subDays(2)->addHours(4),
                    'created_by_user_id' => $cskhUser?->id,
                ]
            );

            ShipmentProof::updateOrCreate(
                ['shipment_id' => $shipment1->id],
                [
                    'photo_url' => 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=800&auto=format&fit=crop',
                    'caption'   => 'Ảnh chữ ký khách hàng và gói hàng nguyên seal',
                ]
            );
        }

        if ($orderShipping) {
            $shipment2 = Shipment::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shipment_code' => 'SHP-20261107-002'],
                [
                    'tenant_id'          => $tenant->id,
                    'shipment_code'      => 'SHP-20261107-002',
                    'repair_order_id'    => $orderShipping->id,
                    'partner_id'         => $partnerGrab?->id,
                    'delivery_method'    => 'delivery',
                    'carrier_name'       => 'GrabExpress Giao Siêu Tốc',
                    'tracking_code'      => 'GRAB-261107-4432',
                    'delivery_address'   => $orderShipping->customer?->address ?? '456 Lê Văn Sỹ, Phường 14, Quận 3, TP.HCM',
                    'scheduled_at'       => Carbon::now()->subHour(),
                    'status'             => 'shipping',
                    'notes'              => 'Tài xế Grab đang di chuyển giao hàng cho khách',
                    'delivered_at'       => null,
                    'created_by_user_id' => $cskhUser?->id,
                ]
            );
        }

        if ($orderPending) {
            $shipment3 = Shipment::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'shipment_code' => 'SHP-20261107-003'],
                [
                    'tenant_id'          => $tenant->id,
                    'shipment_code'      => 'SHP-20261107-003',
                    'repair_order_id'    => $orderPending->id,
                    'partner_id'         => null,
                    'delivery_method'    => 'pickup',
                    'carrier_name'       => 'Khách nhận trực tiếp tại quầy',
                    'tracking_code'      => 'PICKUP-' . $orderPending->order_code,
                    'delivery_address'   => 'Quầy tiếp tân FIXO Chi nhánh Quận 1',
                    'scheduled_at'       => Carbon::now()->addHours(2),
                    'status'             => 'pending',
                    'notes'              => 'Chờ khách ghé quầy sau giờ tan tầm',
                    'delivered_at'       => null,
                    'created_by_user_id' => $cskhUser?->id,
                ]
            );
        }
    }
}
