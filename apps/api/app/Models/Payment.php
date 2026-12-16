<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payment extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'payment_code',
        'repair_order_id',
        'amount',
        'payment_method',
        'transaction_ref',
        'status',
        'paid_at',
        'received_by_user_id',
        'notes',
        'refund_amount',
        'refund_reason',
        'refund_method',
        'refunded_at',
        'refunded_by_user_id',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'refund_amount' => 'decimal:2',
            'paid_at' => 'datetime',
            'refunded_at' => 'datetime',
        ];
    }

    /** @var array<string, bool> */
    protected static array $hasTenantColumnCache = [];

    protected static function hasTenantIdColumn(?string $connection = null): bool
    {
        $conn = $connection ?? (string) config('database.default');
        if (! array_key_exists($conn, self::$hasTenantColumnCache)) {
            try {
                self::$hasTenantColumnCache[$conn] = \Illuminate\Support\Facades\Schema::connection($conn)->hasColumn('payments', 'tenant_id');
            } catch (\Throwable) {
                self::$hasTenantColumnCache[$conn] = false;
            }
        }

        return self::$hasTenantColumnCache[$conn];
    }

    protected static function booted(): void
    {
        static::creating(function (Payment $payment): void {
            if (! self::hasTenantIdColumn($payment->getConnectionName())) {
                unset($payment->attributes['tenant_id']);
                return;
            }

            if (! empty($payment->tenant_id)) {
                return;
            }

            if (! empty($payment->repair_order_id)) {
                $orderTenantId = RepairOrder::withoutGlobalScopes()
                    ->whereKey($payment->repair_order_id)
                    ->value('tenant_id');
                if ($orderTenantId !== null) {
                    $payment->tenant_id = (int) $orderTenantId;
                    return;
                }
            }

            $user = \App\Models\Scopes\TenantScope::resolveAuthenticatedUser();
            if ($user && ! empty($user->tenant_id)) {
                $payment->tenant_id = (int) $user->tenant_id;
            }
        });

        $invalidate = static function (Payment $payment): void {
            $tenantId = $payment->tenant_id !== null ? (int) $payment->tenant_id : null;
            if ($tenantId === null && ! empty($payment->repair_order_id)) {
                $resolved = RepairOrder::withoutGlobalScopes()
                    ->whereKey($payment->repair_order_id)
                    ->value('tenant_id');
                $tenantId = $resolved !== null ? (int) $resolved : null;
            }

            \App\Services\DashboardCacheService::invalidate($tenantId, ['kpi', 'shift']);
        };

        static::saved($invalidate);
        static::deleted($invalidate);
    }

    public function repairOrder(): BelongsTo
    {
        return $this->belongsTo(RepairOrder::class);
    }

    public function receivedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'received_by_user_id');
    }

    public function refundedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'refunded_by_user_id');
    }
}
