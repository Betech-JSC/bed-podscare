<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use App\Models\Traits\BelongsToTenant;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<\Database\Factories\UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, BelongsToTenant;

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'tenant_id',
        'branch_id',
        'name',
        'email',
        'phone',
        'password',
        'avatar_url',
        'is_active',
    ];

    protected $attributes = [
        'role' => 'technician',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        $invalidate = static function (User $user): void {
            \App\Services\DashboardCacheService::invalidate(
                $user->tenant_id !== null ? (int) $user->tenant_id : null,
                ['kpi', 'saas', 'platform']
            );
        };

        static::saved($invalidate);
        static::deleted($invalidate);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function createdOrders(): HasMany
    {
        return $this->hasMany(RepairOrder::class, 'created_by_user_id');
    }

    public function assignedOrders(): HasMany
    {
        return $this->hasMany(RepairOrder::class, 'technician_id');
    }

    public function inspectedQcs(): HasMany
    {
        return $this->hasMany(QcInspection::class, 'inspector_id');
    }

    public function workShifts(): HasMany
    {
        return $this->hasMany(WorkShift::class, 'cashier_id');
    }

    public function cashTransactions(): HasMany
    {
        return $this->hasMany(CashTransaction::class, 'created_by_user_id');
    }
}
