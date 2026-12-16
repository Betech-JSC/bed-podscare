<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

class SystemSetting extends Model
{
    protected $table = 'system_settings';

    protected $fillable = [
        'key',
        'value',
    ];

    /**
     * Bộ nhớ đệm tĩnh trong vòng đời request cho các cấu hình hệ thống.
     *
     * @var array<string, mixed>
     */
    protected static array $memoryCache = [];

    /**
     * Theo dõi các khóa đã lưu cross-request cache để hỗ trợ clearCache().
     *
     * @var array<string, bool>
     */
    protected static array $cachedKeys = [];

    protected static function cacheKey(string $key): string
    {
        return "system_setting:{$key}";
    }

    protected static function booted(): void
    {
        static::saved(function (SystemSetting $setting) {
            $key = (string) $setting->key;
            unset(self::$memoryCache[$key]);
            try {
                Cache::forget(self::cacheKey($key));
            } catch (\Throwable) {
                // Ignore cache store errors
            }
        });

        static::deleted(function (SystemSetting $setting) {
            $key = (string) $setting->key;
            unset(self::$memoryCache[$key]);
            try {
                Cache::forget(self::cacheKey($key));
            } catch (\Throwable) {
                // Ignore cache store errors
            }
        });
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        if (array_key_exists($key, self::$memoryCache)) {
            return self::$memoryCache[$key] ?? $default;
        }

        $cacheKey = self::cacheKey($key);
        try {
            $cached = Cache::get($cacheKey);
            if (is_array($cached) && array_key_exists('found', $cached)) {
                self::$cachedKeys[$key] = true;
                self::$memoryCache[$key] = $cached['found'] ? $cached['value'] : null;

                return $cached['found'] ? ($cached['value'] ?? $default) : $default;
            }
        } catch (\Throwable) {
            // Fall back to DB
        }

        try {
            $setting = static::where('key', $key)->first();
            if (! $setting) {
                self::$memoryCache[$key] = null;
                self::$cachedKeys[$key] = true;
                try {
                    Cache::put($cacheKey, ['found' => false, 'value' => null], 600);
                } catch (\Throwable) {
                    // Ignore cache store errors
                }

                return $default;
            }

            $decoded = json_decode((string) $setting->value, true);
            $resolved = json_last_error() === JSON_ERROR_NONE ? $decoded : $setting->value;
            self::$memoryCache[$key] = $resolved;
            self::$cachedKeys[$key] = true;

            try {
                Cache::put($cacheKey, ['found' => true, 'value' => $resolved], 600);
            } catch (\Throwable) {
                // Ignore cache store errors
            }

            return $resolved ?? $default;
        } catch (\Throwable) {
            return $default;
        }
    }

    public static function set(string $key, mixed $value): void
    {
        try {
            $val = is_array($value) || is_object($value) ? json_encode($value) : (string) $value;

            static::updateOrCreate(
                ['key' => $key],
                ['value' => $val]
            );

            $decoded = json_decode((string) $val, true);
            $resolved = json_last_error() === JSON_ERROR_NONE ? $decoded : $val;

            try {
                Cache::forget(self::cacheKey($key));
            } catch (\Throwable) {
                // Ignore cache store errors
            }

            self::$memoryCache[$key] = $resolved;
            self::$cachedKeys[$key] = true;
        } catch (\Throwable) {
            // Silently handle if table is not available
        }
    }

    public static function clearMemoryCache(): void
    {
        self::$memoryCache = [];
    }

    public static function clearCache(?string $key = null): void
    {
        if ($key !== null) {
            unset(self::$memoryCache[$key], self::$cachedKeys[$key]);
            try {
                Cache::forget(self::cacheKey($key));
            } catch (\Throwable) {
                // Ignore cache store errors
            }

            return;
        }

        $keys = array_unique(array_merge(
            ['platform_sepay_config'],
            array_keys(self::$memoryCache),
            array_keys(self::$cachedKeys)
        ));

        self::$memoryCache = [];
        self::$cachedKeys = [];

        try {
            foreach ($keys as $k) {
                Cache::forget(self::cacheKey((string) $k));
            }
        } catch (\Throwable) {
            // Ignore cache store errors
        }
    }

    /**
     * Lấy cấu hình SePay Platform thống nhất: ưu tiên SystemSetting('platform_sepay_config'),
     * sau đó fallback về config('sepay.*') / config('services.sepay.*').
     *
     * @return array<string, mixed>
     */
    public static function getPlatformSepayConfig(): array
    {
        $saved = static::get('platform_sepay_config');
        $saved = is_array($saved) ? $saved : [];

        $bankCode = array_key_exists('bank_code', $saved) && $saved['bank_code'] !== null
            ? (string) $saved['bank_code']
            : (string) config('sepay.bank_code', 'MB');

        $bankName = array_key_exists('bank_name', $saved) && $saved['bank_name'] !== null
            ? (string) $saved['bank_name']
            : 'MBBank - Ngân hàng Quân Đội';

        $accountNumber = array_key_exists('account_number', $saved) && $saved['account_number'] !== null
            ? (string) $saved['account_number']
            : (string) config('sepay.account_number', '0388960848');

        $accountName = array_key_exists('account_name', $saved) && $saved['account_name'] !== null
            ? (string) $saved['account_name']
            : (array_key_exists('account_holder', $saved) && $saved['account_holder'] !== null
                ? (string) $saved['account_holder']
                : (string) config('sepay.account_holder', 'CONG TY FIXO VIET NAM'));

        $apiToken = array_key_exists('api_token', $saved) && $saved['api_token'] !== null && $saved['api_token'] !== ''
            ? (string) $saved['api_token']
            : (string) (config('services.sepay.api_key') ?? '');

        $webhookSecret = array_key_exists('webhook_secret', $saved) && $saved['webhook_secret'] !== null && $saved['webhook_secret'] !== ''
            ? (string) $saved['webhook_secret']
            : (array_key_exists('api_token', $saved) && $saved['api_token'] !== null && $saved['api_token'] !== ''
                ? (string) $saved['api_token']
                : (string) (config('sepay.webhook_secret')
                    ?: config('services.sepay.webhook_secret')
                    ?: config('services.sepay.api_key')
                    ?: ''));

        return array_merge($saved, [
            'bank_code'      => $bankCode,
            'bank_name'      => $bankName,
            'account_number' => $accountNumber,
            'account_name'   => $accountName,
            'account_holder' => $accountName,
            'api_token'      => $apiToken,
            'webhook_secret' => $webhookSecret,
            'webhook_url'    => url('/api/v1/webhooks/sepay'),
            'qr_template'    => (string) ($saved['qr_template'] ?? config('sepay.qr_template', 'compact2')),
            'is_connected'   => $bankCode !== '' && $accountNumber !== '',
        ]);
    }
}
