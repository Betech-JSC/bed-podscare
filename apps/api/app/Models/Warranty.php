<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Warranty extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'warranty_code',
        'repair_order_id',
        'customer_id',
        'device_model_id',
        'coverage_item',
        'start_date',
        'duration_days',
        'end_date',
        'status',
        'revoked_at',
        'revoked_reason',
    ];

    protected function casts(): array
    {
        return [
            'tenant_id' => 'integer',
            'start_date' => 'date',
            'end_date' => 'date',
            'duration_days' => 'integer',
            'revoked_at' => 'datetime',
        ];
    }

    /** @var array<string, bool> */
    protected static array $hasTenantColumnCache = [];

    protected static function hasTenantIdColumn(?string $connection = null): bool
    {
        $conn = $connection ?? (string) config('database.default');
        if (! array_key_exists($conn, self::$hasTenantColumnCache)) {
            try {
                self::$hasTenantColumnCache[$conn] = \Illuminate\Support\Facades\Schema::connection($conn)->hasColumn('warranties', 'tenant_id');
            } catch (\Throwable) {
                self::$hasTenantColumnCache[$conn] = false;
            }
        }

        return self::$hasTenantColumnCache[$conn];
    }

    protected static function booted(): void
    {
        static::creating(function (Warranty $warranty): void {
            if (! self::hasTenantIdColumn($warranty->getConnectionName())) {
                unset($warranty->attributes['tenant_id']);
                return;
            }

            if (! empty($warranty->tenant_id)) {
                return;
            }

            if (! empty($warranty->repair_order_id)) {
                $orderTenantId = RepairOrder::withoutGlobalScopes()
                    ->whereKey($warranty->repair_order_id)
                    ->value('tenant_id');
                if ($orderTenantId !== null) {
                    $warranty->tenant_id = (int) $orderTenantId;
                    return;
                }
            }

            if (! empty($warranty->customer_id)) {
                $customerTenantId = Customer::withoutGlobalScopes()
                    ->whereKey($warranty->customer_id)
                    ->value('tenant_id');
                if ($customerTenantId !== null) {
                    $warranty->tenant_id = (int) $customerTenantId;
                    return;
                }
            }

            $user = \App\Models\Scopes\TenantScope::resolveAuthenticatedUser();
            if ($user && ! empty($user->tenant_id)) {
                $warranty->tenant_id = (int) $user->tenant_id;
            }
        });
    }

    public function repairOrder(): BelongsTo
    {
        return $this->belongsTo(RepairOrder::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function deviceModel(): BelongsTo
    {
        return $this->belongsTo(DeviceModel::class);
    }

    public function claims(): HasMany
    {
        return $this->hasMany(WarrantyClaim::class);
    }
}
