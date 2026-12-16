<?php

namespace App\Models\Scopes;

use App\Models\Tenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;

class TenantScope implements Scope
{
    public const MASTER_TENANT_CACHE_KEY = 'tenant_scope:master_tenant_id';

    /**
     * Bộ nhớ đệm tĩnh trong vòng đời request cho ID của gian hàng mặc định (fixo-master).
     */
    protected static ?int $cachedMasterTenantId = null;

    /**
     * Cờ đánh dấu đã phân giải fixo-master trong request hiện tại (bao gồm cả negative cache khi không tồn tại).
     */
    protected static bool $masterTenantResolved = false;

    /**
     * Cờ chống đệ quy vô hạn khi Guard (Sanctum) đang truy vấn model User để xác thực Bearer Token.
     */
    protected static bool $isResolvingUser = false;

    /**
     * Phân giải và lưu đệm ID của gian hàng fixo-master để tránh truy vấn lặp N+1 trên mọi model.
     */
    public static function resolveMasterTenantId(): ?int
    {
        if (self::$masterTenantResolved) {
            return self::$cachedMasterTenantId;
        }

        if (! app()->environment('testing')) {
            try {
                $cachedId = Cache::get(self::MASTER_TENANT_CACHE_KEY);
                if (is_int($cachedId) && $cachedId > 0) {
                    self::$cachedMasterTenantId = $cachedId;
                    self::$masterTenantResolved = true;

                    return self::$cachedMasterTenantId;
                }
            } catch (\Throwable) {
                // Fall back to DB
            }
        }

        $id = Tenant::where('code', 'fixo-master')->value('id');
        self::$masterTenantResolved = true;
        if ($id !== null) {
            self::$cachedMasterTenantId = (int) $id;

            if (! app()->environment('testing')) {
                try {
                    Cache::put(self::MASTER_TENANT_CACHE_KEY, self::$cachedMasterTenantId, 3600);
                } catch (\Throwable) {
                    // Ignore cache store errors
                }
            }
        } else {
            self::$cachedMasterTenantId = null;
        }

        return self::$cachedMasterTenantId;
    }

    /**
     * Xóa duy nhất bộ nhớ đệm tĩnh trong vòng đời request (giữ nguyên cross-request Cache).
     */
    public static function clearMemoryCache(): void
    {
        self::$cachedMasterTenantId = null;
        self::$masterTenantResolved = false;
        self::$isResolvingUser = false;
    }

    /**
     * Xóa bộ nhớ đệm của master tenant (cả tĩnh lẫn cross-request Cache).
     */
    public static function clearCache(): void
    {
        self::$cachedMasterTenantId = null;
        self::$masterTenantResolved = false;
        self::$isResolvingUser = false;

        try {
            Cache::forget(self::MASTER_TENANT_CACHE_KEY);
        } catch (\Throwable) {
            // Bỏ qua nếu cache store chưa sẵn sàng
        }
    }

    /**
     * Lấy thông tin người dùng đang đăng nhập một cách an toàn, chống đệ quy khi Guard đang nạp model User.
     */
    public static function resolveAuthenticatedUser(): ?\Illuminate\Contracts\Auth\Authenticatable
    {
        if (self::$isResolvingUser) {
            return null;
        }

        self::$isResolvingUser = true;
        try {
            return Auth::user() ?? (app()->bound('request') ? request()?->user() : null);
        } finally {
            self::$isResolvingUser = false;
        }
    }

    /**
     * Apply the scope to a given Eloquent query builder.
     */
    public function apply(Builder $builder, Model $model): void
    {
        if (self::$isResolvingUser) {
            return;
        }

        if ($model instanceof \App\Models\User && ! Auth::hasUser()) {
            return;
        }

        $user = self::resolveAuthenticatedUser();

        if (! $user) {
            return;
        }

        // Super Admin có tenant_id = null hoặc role = super_admin, tự động bypass
        if ($user->role === 'super_admin') {
            return;
        }

        // Nếu người dùng hiện tại có tenant_id, áp dụng cách ly dòng theo tenant_id
        if (! empty($user->tenant_id)) {
            $masterTenantId = self::resolveMasterTenantId();

            // Với master tenant (fixo-master), hỗ trợ backward compatibility cho dữ liệu legacy
            if ($masterTenantId && (int) $user->tenant_id === (int) $masterTenantId) {
                $builder->where(function ($query) use ($model, $user) {
                    $query->where($model->getTable() . '.tenant_id', $user->tenant_id)
                        ->orWhereNull($model->getTable() . '.tenant_id');
                });
            } else {
                $builder->where($model->getTable() . '.tenant_id', $user->tenant_id);
            }
        }
    }
}
