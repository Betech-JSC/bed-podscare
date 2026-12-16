<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;

class DashboardCacheService
{
    public const VALID_SCOPES = ['kpi', 'shift', 'saas', 'platform'];

    /**
     * Trả về phiên bản hiện tại của (scope, tenantId).
     */
    public static function version(string $scope, ?int $tenantId): int
    {
        $resolvedTenant = self::resolveTenantId($scope, $tenantId);

        try {
            return max(1, (int) Cache::get(self::versionKey($scope, $resolvedTenant), 1));
        } catch (\Throwable) {
            return 1;
        }
    }

    /**
     * Đọc hoặc lưu đệm dữ liệu Dashboard theo versioned cache key (tương thích redis/database/file/array).
     *
     * @param  array<string, mixed>  $params
     * @template TValue
     * @param  callable(): TValue  $callback
     * @return TValue
     */
    public static function remember(
        string $scope,
        string $endpoint,
        ?int $tenantId,
        ?int $branchId,
        array $params,
        int $ttlSeconds,
        callable $callback
    ): mixed {
        if (self::shouldBypassCache()) {
            return $callback();
        }

        $resolvedTenant = self::resolveTenantId($scope, $tenantId);
        $resolvedBranch = $branchId !== null && $branchId > 0 ? $branchId : 0;
        $ttl = max(1, $ttlSeconds);

        try {
            $ver = self::version($scope, $resolvedTenant);
            $sorted = self::sortParamsRecursive($params);
            $hash = sha1((string) json_encode($sorted, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            $key = "dash:v1:{$scope}:{$endpoint}:t{$resolvedTenant}:v{$ver}:b{$resolvedBranch}:{$hash}";

            return Cache::remember($key, $ttl, $callback);
        } catch (\Throwable) {
            return $callback();
        }
    }

    /**
     * Tăng phiên bản cache để vô hiệu hóa toàn bộ khóa thuộc tenant & scopes chỉ định.
     *
     * @param  string|array<int, string>  $scopes
     */
    public static function invalidate(?int $tenantId, string|array $scopes = 'all'): void
    {
        $targetScopes = $scopes === 'all'
            ? self::VALID_SCOPES
            : (is_array($scopes) ? $scopes : [$scopes]);

        foreach ($targetScopes as $scope) {
            $scope = trim((string) $scope);
            if ($scope === '') {
                continue;
            }

            $resolvedTenant = self::resolveTenantId($scope, $tenantId);
            self::bumpVersion($scope, $resolvedTenant);

            // Nếu là tenant cụ thể nhưng có cache dùng chung tenant=0 (vd super_admin xem tổng hợp), bump thêm tenant=0 cho scope platform/kpi
            if ($resolvedTenant > 0 && in_array($scope, ['platform', 'kpi'], true)) {
                self::bumpVersion($scope, 0);
            }
        }
    }

    protected static function bumpVersion(string $scope, int $tenantId): void
    {
        try {
            $verKey = self::versionKey($scope, $tenantId);
            $nextVer = max(1, (int) Cache::get($verKey, 1)) + 1;
            Cache::put($verKey, $nextVer, 86400);
        } catch (\Throwable) {
            // Bỏ qua nếu cache store chưa sẵn sàng
        }
    }

    protected static function resolveTenantId(string $scope, ?int $tenantId): int
    {
        if ($scope === 'platform') {
            return 0;
        }

        return $tenantId !== null && $tenantId > 0 ? $tenantId : 0;
    }

    protected static function versionKey(string $scope, int $tenantId): string
    {
        return "dash:ver:v1:{$scope}:t{$tenantId}";
    }

    protected static function shouldBypassCache(): bool
    {
        try {
            if (! app()->bound('request')) {
                return false;
            }

            $req = request();

            return $req->boolean('fresh') || $req->boolean('no_cache');
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    protected static function sortParamsRecursive(array $params): array
    {
        foreach ($params as $k => $v) {
            if (is_array($v)) {
                $params[$k] = self::sortParamsRecursive($v);
            }
        }
        ksort($params);

        return $params;
    }
}
