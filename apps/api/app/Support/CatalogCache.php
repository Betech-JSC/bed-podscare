<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;

class CatalogCache
{
    /**
     * Lấy số phiên bản hiện tại của namespace cache.
     */
    public static function version(string $namespace): int
    {
        try {
            return max(1, (int) Cache::get(self::versionKey($namespace), 1));
        } catch (\Throwable) {
            return 1;
        }
    }

    /**
     * Tăng phiên bản namespace để vô hiệu hóa an toàn mọi khóa cache liên quan (tương thích mọi cache driver).
     */
    public static function bump(string $namespace): void
    {
        try {
            $nextVersion = self::version($namespace) + 1;
            Cache::put(self::versionKey($namespace), $nextVersion, 86400);
        } catch (\Throwable) {
            // Bỏ qua nếu cache store chưa sẵn sàng
        }
    }

    /**
     * Đọc hoặc lưu đệm giá trị theo namespace có phiên bản.
     *
     * @template TValue
     * @param  callable(): TValue  $callback
     * @return TValue
     */
    public static function remember(string $namespace, string $key, int $ttlSeconds, callable $callback): mixed
    {
        try {
            $version = self::version($namespace);
            $fullKey = "catalog:{$namespace}:v{$version}:{$key}";

            return Cache::remember($fullKey, $ttlSeconds, $callback);
        } catch (\Throwable) {
            return $callback();
        }
    }

    protected static function versionKey(string $namespace): string
    {
        return "catalog_ver:{$namespace}";
    }
}
