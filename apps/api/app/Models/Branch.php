<?php

namespace App\Models;

use App\Models\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Branch extends Model
{
    use HasFactory, BelongsToTenant;

    protected $fillable = [
        'tenant_id',
        'code',
        'name',
        'address',
        'phone',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (Branch $branch) {
            if ($branch->phone === null) {
                $branch->phone = '';
            }
        });

        static::saved(function (Branch $branch) {
            \App\Support\CatalogCache::bump('branches');
            \App\Services\DashboardCacheService::invalidate(
                $branch->tenant_id !== null ? (int) $branch->tenant_id : null,
                ['kpi', 'saas', 'platform']
            );
        });

        static::deleted(function (Branch $branch) {
            \App\Support\CatalogCache::bump('branches');
            \App\Services\DashboardCacheService::invalidate(
                $branch->tenant_id !== null ? (int) $branch->tenant_id : null,
                ['kpi', 'saas', 'platform']
            );
        });
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    public function repairOrders(): HasMany
    {
        return $this->hasMany(RepairOrder::class);
    }

    public function inventoryTransactions(): HasMany
    {
        return $this->hasMany(InventoryTransaction::class);
    }

    public function branchParts(): HasMany
    {
        return $this->hasMany(BranchPart::class);
    }

    public function workShifts(): HasMany
    {
        return $this->hasMany(WorkShift::class);
    }

    public function cashTransactions(): HasMany
    {
        return $this->hasMany(CashTransaction::class);
    }
}
