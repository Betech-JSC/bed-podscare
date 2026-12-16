<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SaasInvoice extends Model
{
    use HasFactory;

    protected $table = 'saas_invoices';

    protected $fillable = [
        'tenant_id',
        'plan_id',
        'billing_cycle',
        'amount',
        'reference_code',
        'status',
        'payment_method',
        'paid_at',
        'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'paid_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::saved(function (SaasInvoice $invoice): void {
            if ($invoice->tenant_id !== null) {
                \App\Services\DashboardCacheService::invalidate((int) $invoice->tenant_id, 'saas');
            }
            \App\Services\DashboardCacheService::invalidate(0, 'platform');
        });

        static::deleted(function (SaasInvoice $invoice): void {
            if ($invoice->tenant_id !== null) {
                \App\Services\DashboardCacheService::invalidate((int) $invoice->tenant_id, 'saas');
            }
            \App\Services\DashboardCacheService::invalidate(0, 'platform');
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(SubscriptionPlan::class, 'plan_id');
    }

    public function sepayTransactions(): HasMany
    {
        return $this->hasMany(SepayTransaction::class, 'saas_invoice_id');
    }

    public function isPaid(): bool
    {
        return $this->status === 'paid';
    }

    public function isPending(): bool
    {
        return $this->status === 'pending';
    }
}
