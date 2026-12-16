<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InventoryTransaction extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'transaction_code',
        'part_id',
        'branch_id',
        'repair_order_id',
        'transaction_type',
        'quantity',
        'unit_cost',
        'supplier_name',
        'notes',
        'created_by_user_id',
    ];

    protected function casts(): array
    {
        return [
            'tenant_id' => 'integer',
            'quantity' => 'integer',
            'unit_cost' => 'decimal:2',
        ];
    }

    /** @var array<string, bool> */
    protected static array $hasTenantColumnCache = [];

    protected static function hasTenantIdColumn(?string $connection = null): bool
    {
        $conn = $connection ?? (string) config('database.default');
        if (! array_key_exists($conn, self::$hasTenantColumnCache)) {
            try {
                self::$hasTenantColumnCache[$conn] = \Illuminate\Support\Facades\Schema::connection($conn)->hasColumn('inventory_transactions', 'tenant_id');
            } catch (\Throwable) {
                self::$hasTenantColumnCache[$conn] = false;
            }
        }

        return self::$hasTenantColumnCache[$conn];
    }

    protected static function booted(): void
    {
        static::creating(function (InventoryTransaction $tx): void {
            if (! self::hasTenantIdColumn($tx->getConnectionName())) {
                unset($tx->attributes['tenant_id']);
                return;
            }

            if (! empty($tx->tenant_id)) {
                return;
            }

            if (! empty($tx->part_id)) {
                $partTenantId = Part::withoutGlobalScopes()
                    ->whereKey($tx->part_id)
                    ->value('tenant_id');
                if ($partTenantId !== null) {
                    $tx->tenant_id = (int) $partTenantId;
                    return;
                }
            }

            if (! empty($tx->branch_id)) {
                $branchTenantId = Branch::withoutGlobalScopes()
                    ->whereKey($tx->branch_id)
                    ->value('tenant_id');
                if ($branchTenantId !== null) {
                    $tx->tenant_id = (int) $branchTenantId;
                    return;
                }
            }

            if (! empty($tx->repair_order_id)) {
                $orderTenantId = RepairOrder::withoutGlobalScopes()
                    ->whereKey($tx->repair_order_id)
                    ->value('tenant_id');
                if ($orderTenantId !== null) {
                    $tx->tenant_id = (int) $orderTenantId;
                    return;
                }
            }

            $user = \App\Models\Scopes\TenantScope::resolveAuthenticatedUser();
            if ($user && ! empty($user->tenant_id)) {
                $tx->tenant_id = (int) $user->tenant_id;
            }
        });

        $invalidate = static function (InventoryTransaction $tx): void {
            $tenantId = $tx->tenant_id !== null ? (int) $tx->tenant_id : null;
            \App\Services\DashboardCacheService::invalidate($tenantId, ['kpi']);
        };

        static::saved($invalidate);
        static::deleted($invalidate);
    }

    public function part(): BelongsTo
    {
        return $this->belongsTo(Part::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function repairOrder(): BelongsTo
    {
        return $this->belongsTo(RepairOrder::class);
    }

    public function createdByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function toArray(): array
    {
        $user = request()?->user();
        if (! $user || ! in_array($user->role, ['admin', 'super_admin'], true)) {
            $this->makeHidden('unit_cost');
        }

        return parent::toArray();
    }
}
