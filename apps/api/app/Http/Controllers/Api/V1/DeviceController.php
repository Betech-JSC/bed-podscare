<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ChecklistTemplate;
use App\Models\DeviceModel;
use App\Support\CatalogCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class DeviceController extends Controller
{
    protected function resolveCacheScopeKey(Request $request): string
    {
        $user = $request->user('sanctum') ?? $request->user();
        if (! $user) {
            return 'guest';
        }
        if ($user->role === 'super_admin') {
            return 'super_admin';
        }

        return 'tenant:' . ((int) ($user->tenant_id ?? 0));
    }
    /**
     * Áp dụng bộ lọc cô lập dữ liệu dòng thiết bị theo Tenant.
     */
    protected function applyTenantFilter($query, Request $request)
    {
        $user = $request->user('sanctum') ?? $request->user();
        $masterTenantId = \App\Models\Scopes\TenantScope::resolveMasterTenantId();

        if (! $user) {
            return $query->where(function ($q) use ($masterTenantId) {
                $q->whereNull('tenant_id');
                if ($masterTenantId) {
                    $q->orWhere('tenant_id', $masterTenantId);
                }
            });
        }

        if ($user->role !== 'super_admin') {
            $tenantId = $user->tenant_id;
            $query->where(function ($q) use ($tenantId, $masterTenantId) {
                $q->whereNull('tenant_id');
                if ($tenantId) {
                    $q->orWhere('tenant_id', $tenantId);
                } elseif ($masterTenantId) {
                    $q->orWhere('tenant_id', $masterTenantId);
                }
            });
        }

        return $query;
    }

    protected function canModifyDevice($user, DeviceModel $device): bool
    {
        if (! $user) {
            return false;
        }
        if ($user->role === 'super_admin') {
            return true;
        }
        if ($device->tenant_id !== null) {
            return ! empty($user->tenant_id) && (int) $device->tenant_id === (int) $user->tenant_id;
        }
        $masterTenantId = \App\Models\Scopes\TenantScope::resolveMasterTenantId();

        return empty($user->tenant_id) || ($masterTenantId && (int) $user->tenant_id === (int) $masterTenantId);
    }

    /**
     * Danh sách thiết bị kèm theo checklist templates của từng máy.
     */
    public function index(Request $request): JsonResponse
    {
        $includeInactive = $request->boolean('include_inactive');
        $category = $request->input('category');
        $cacheKey = 'index:' . md5(json_encode([
            'scope'            => $this->resolveCacheScopeKey($request),
            'include_inactive' => $includeInactive,
            'category'         => $category,
        ]));

        $devices = CatalogCache::remember('devices', $cacheKey, 300, function () use ($request, $includeInactive, $category) {
            $query = $this->applyTenantFilter(DeviceModel::query(), $request)
                ->with(['checklistTemplates' => function ($q) {
                    $q->where('is_active', true)->orderBy('order_index', 'asc');
                }])
                ->withCount('repairServices');

            if (! $includeInactive) {
                $query->where('is_active', true);
            }

            if ($category) {
                $query->where('category', $category);
            }

            return $query->orderBy('category', 'asc')
                ->orderBy('name', 'asc')
                ->get();
        });

        return $this->success($devices, 'Lấy danh mục thiết bị thành công.');
    }

    /**
     * Lấy danh sách danh mục thiết bị động (kết hợp CSDL và mặc định).
     */
    public function categories(Request $request): JsonResponse
    {
        $cacheKey = 'categories:' . $this->resolveCacheScopeKey($request);

        $allCategories = CatalogCache::remember('devices', $cacheKey, 300, function () use ($request) {
            $defaultCategories = ['AirPods', 'Apple Watch', 'Apple Pencil', 'MacBook', 'iPad'];

            $deviceCats = $this->applyTenantFilter(DeviceModel::query(), $request)
                ->distinct()
                ->whereNotNull('category')
                ->pluck('category')
                ->filter()
                ->toArray();

            $checklistCats = ChecklistTemplate::distinct()
                ->whereNotNull('category')
                ->pluck('category')
                ->filter()
                ->toArray();

            return array_values(array_unique(array_merge($defaultCategories, $deviceCats, $checklistCats)));
        });

        return $this->success($allCategories, 'Lấy danh sách danh mục thiết bị thành công.');
    }

    /**
     * Thêm mới danh mục thiết bị.
     */
    public function storeCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:50'],
        ]);

        $name = trim($validated['name']);

        // Lưu bản ghi checklist template mặc định để bảo đảm danh mục được lưu vào DB
        ChecklistTemplate::firstOrCreate(
            [
                'category' => $name,
                'device_model_id' => null,
                'item_name' => 'Kiểm tra ngoại quan',
            ],
            [
                'description' => 'Kiểm tra trầy xước, nứt vỡ ngoại quan',
                'type' => 'visual',
                'order_index' => 1,
                'is_active' => true,
            ]
        );

        return $this->created(['name' => $name], "Tạo danh mục {$name} thành công.");
    }

    /**
     * Tạo mới dòng thiết bị kèm theo checklist templates.
     */
    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        $tenantId = $user?->role === 'super_admin'
            ? $request->input('tenant_id')
            : $user?->tenant_id;

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'category' => ['required', 'string', 'max:50'],
            'model_code' => [
                'nullable',
                'string',
                'max:100',
                Rule::unique('device_models', 'model_code')->where(function ($q) use ($tenantId) {
                    if ($tenantId) {
                        $q->where('tenant_id', $tenantId);
                    } else {
                        $q->whereNull('tenant_id');
                    }
                }),
            ],
            'release_year' => ['nullable', 'integer', 'min:2000', 'max:2100'],
            'manufacturer' => ['nullable', 'string', 'max:100'],
            'has_anc' => ['nullable', 'boolean'],
            'image_url' => ['nullable', 'string', 'max:500'],
            'is_active' => ['nullable', 'boolean'],
            'checks' => ['required', 'array', 'min:1'],
            'checks.*' => ['required', 'string', 'max:150'],
        ]);

        $device = DB::transaction(function () use ($validated, $tenantId) {
            $modelCode = $validated['model_code'] ?? null;
            if (empty($modelCode)) {
                $base = strtoupper(Str::slug($validated['name'], '-'));
                $modelCode = ($base ?: 'MOD') . '-' . strtoupper(Str::random(6));
            }

            $device = DeviceModel::create([
                'tenant_id' => $tenantId,
                'name' => trim($validated['name']),
                'category' => trim($validated['category']),
                'model_code' => $modelCode,
                'release_year' => $validated['release_year'] ?? (int) date('Y'),
                'manufacturer' => $validated['manufacturer'] ?? 'Apple',
                'has_anc' => $validated['has_anc'] ?? false,
                'image_url' => $validated['image_url'] ?? null,
                'is_active' => $validated['is_active'] ?? true,
            ]);

            $now = now();
            $templateRows = [];
            foreach ($validated['checks'] as $index => $item) {
                $itemTrimmed = trim($item);
                if ($itemTrimmed !== '') {
                    $templateRows[] = [
                        'device_model_id' => $device->id,
                        'category'        => $device->category,
                        'item_name'       => $itemTrimmed,
                        'type'            => 'functional',
                        'order_index'     => $index + 1,
                        'is_active'       => true,
                        'created_at'      => $now,
                        'updated_at'      => $now,
                    ];
                }
            }
            if (! empty($templateRows)) {
                ChecklistTemplate::insert($templateRows);
            }

            return $device;
        });

        $device->load(['checklistTemplates' => function ($q) {
            $q->where('is_active', true)->orderBy('order_index', 'asc');
        }]);

        CatalogCache::bump('devices');

        return $this->created($device, 'Tạo mới dòng thiết bị thành công.');
    }

    /**
     * Chi tiết thiết bị kèm các dịch vụ áp dụng và checklist templates.
     */
    public function show(Request $request, int $id): JsonResponse
    {
        $device = $this->applyTenantFilter(DeviceModel::query(), $request)
            ->with([
                'checklistTemplates' => function ($q) {
                    $q->where('is_active', true)->orderBy('order_index', 'asc');
                },
                'repairServices' => function ($q) {
                    $q->where('is_active', true);
                },
            ])->find($id);

        if (! $device) {
            return $this->empty('Không tìm thấy dòng thiết bị.');
        }

        return $this->success($device, 'Lấy chi tiết thiết bị thành công.');
    }

    /**
     * Cập nhật dòng thiết bị và đồng bộ checklist templates.
     */
    public function update(Request $request, int $id): JsonResponse
    {
        $device = DeviceModel::find($id);
        if (! $device) {
            return $this->empty('Không tìm thấy dòng thiết bị.');
        }

        $user = $request->user();
        if (! $this->canModifyDevice($user, $device)) {
            return $this->failure('Bạn chỉ có quyền chỉnh sửa dòng thiết bị thuộc cửa hàng của mình.', 403);
        }

        $tenantId = $device->tenant_id;

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'category' => ['sometimes', 'required', 'string', 'max:50'],
            'model_code' => [
                'nullable',
                'string',
                'max:100',
                Rule::unique('device_models', 'model_code')
                    ->where(function ($q) use ($tenantId) {
                        if ($tenantId) {
                            $q->where('tenant_id', $tenantId);
                        } else {
                            $q->whereNull('tenant_id');
                        }
                    })
                    ->ignore($device->id),
            ],
            'release_year' => ['nullable', 'integer', 'min:2000', 'max:2100'],
            'manufacturer' => ['nullable', 'string', 'max:100'],
            'has_anc' => ['nullable', 'boolean'],
            'image_url' => ['nullable', 'string', 'max:500'],
            'is_active' => ['nullable', 'boolean'],
            'checks' => ['nullable', 'array', 'min:1'],
            'checks.*' => ['required', 'string', 'max:150'],
        ]);

        DB::transaction(function () use ($device, $validated) {
            $updateData = [];
            if (isset($validated['name'])) {
                $updateData['name'] = trim($validated['name']);
            }
            if (isset($validated['category'])) {
                $updateData['category'] = trim($validated['category']);
            }
            if (array_key_exists('model_code', $validated)) {
                $updateData['model_code'] = ! empty($validated['model_code']) ? trim($validated['model_code']) : $device->model_code;
            }
            if (array_key_exists('release_year', $validated)) {
                $updateData['release_year'] = $validated['release_year'];
            }
            if (array_key_exists('manufacturer', $validated)) {
                $updateData['manufacturer'] = $validated['manufacturer'] ?? 'Apple';
            }
            if (array_key_exists('has_anc', $validated)) {
                $updateData['has_anc'] = $validated['has_anc'];
            }
            if (array_key_exists('image_url', $validated)) {
                $updateData['image_url'] = $validated['image_url'];
            }
            if (array_key_exists('is_active', $validated)) {
                $updateData['is_active'] = $validated['is_active'];
            }

            if (! empty($updateData)) {
                $device->update($updateData);
            }

            if (isset($validated['checks'])) {
                // Xóa checklist templates cũ của dòng máy này
                ChecklistTemplate::where('device_model_id', $device->id)->delete();

                // Tạo lại checklist templates theo danh sách mới
                $now = now();
                $templateRows = [];
                foreach ($validated['checks'] as $index => $item) {
                    $itemTrimmed = trim($item);
                    if ($itemTrimmed !== '') {
                        $templateRows[] = [
                            'device_model_id' => $device->id,
                            'category'        => $device->category,
                            'item_name'       => $itemTrimmed,
                            'type'            => 'functional',
                            'order_index'     => $index + 1,
                            'is_active'       => true,
                            'created_at'      => $now,
                            'updated_at'      => $now,
                        ];
                    }
                }
                if (! empty($templateRows)) {
                    ChecklistTemplate::insert($templateRows);
                }
            }
        });

        $device->refresh()->load(['checklistTemplates' => function ($q) {
            $q->where('is_active', true)->orderBy('order_index', 'asc');
        }]);

        CatalogCache::bump('devices');

        return $this->success($device, 'Cập nhật dòng thiết bị thành công.');
    }

    /**
     * Xóa dòng máy an toàn: nếu có đơn sửa chữa liên kết thì deactivate, ngược lại xóa sạch.
     */
    public function destroy(Request $request, int $id): JsonResponse
    {
        $device = DeviceModel::find($id);
        if (! $device) {
            return $this->empty('Không tìm thấy dòng thiết bị.');
        }

        $user = $request->user();
        if (! $this->canModifyDevice($user, $device)) {
            return $this->failure('Bạn chỉ có quyền xóa dòng thiết bị thuộc cửa hàng của mình.', 403);
        }

        $hasOrders = $device->repairOrders()->withoutGlobalScopes()->exists();

        if ($hasOrders) {
            $device->update(['is_active' => false]);

            return $this->success(
                $device,
                'Dòng thiết bị đã có đơn sửa chữa liên kết, đã chuyển sang trạng thái ngưng hoạt động.'
            );
        }

        DB::transaction(function () use ($device) {
            ChecklistTemplate::where('device_model_id', $device->id)->delete();
            $device->delete();
        });

        CatalogCache::bump('devices');

        return $this->success(null, 'Xóa dòng thiết bị thành công.');
    }

    /**
     * Danh sách tiêu chí kiểm tra tiếp nhận tiêu chuẩn tại quầy theo dòng thiết bị / danh mục.
     */
    public function checklistTemplate(Request $request): JsonResponse
    {
        $rawModelId = $request->input('device_model_id') ?: $request->input('model_id');
        $modelName = $request->input('model_name');
        $category = $request->input('category');

        $cacheKey = 'checklist:' . md5(json_encode([
            'scope'      => $this->resolveCacheScopeKey($request),
            'model_id'   => $rawModelId,
            'model_name' => $modelName,
            'category'   => $category,
        ]));

        $template = CatalogCache::remember('devices', $cacheKey, 300, function () use ($request, $rawModelId, $modelName, $category) {
            $query = ChecklistTemplate::active();

            $modelId = $rawModelId;
            if (! $modelId && $request->filled('model_name')) {
                $model = $this->applyTenantFilter(DeviceModel::query(), $request)
                    ->where('name', $modelName)
                    ->first();
                $modelId = $model?->id;
            }

            if ($modelId) {
                $model = $this->applyTenantFilter(DeviceModel::query(), $request)->find($modelId);
                if (! $model) {
                    return collect();
                }
                $hasModelSpecific = ChecklistTemplate::active()->where('device_model_id', $modelId)->exists();
                if ($hasModelSpecific) {
                    $query->where('device_model_id', $modelId);
                } else {
                    $cat = $category ?: ($model?->category ?? 'AirPods');
                    $query->where('category', $cat);
                }
            } elseif ($category) {
                $query->where('category', $category);
            } else {
                $query->where('category', 'AirPods');
            }

            return $query->orderBy('order_index', 'asc')
                ->get()
                ->unique('item_name')
                ->values();
        });

        return $this->success($template, 'Lấy checklist mẫu kiểm tra tiếp nhận thành công.');
    }
}
