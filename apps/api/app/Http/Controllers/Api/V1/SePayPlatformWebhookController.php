<?php

namespace App\Http\Controllers\Api\V1;

use App\Events\OrderOperationalEvent;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Notification;
use App\Models\Payment;
use App\Models\RepairOrder;
use App\Models\SaasInvoice;
use App\Models\Scopes\TenantScope;
use App\Models\SepayTransaction;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class SePayPlatformWebhookController extends Controller
{
    /**
     * Xử lý webhook từ SePay Platform VietQR.
     */
    public function handle(Request $request): JsonResponse
    {
        // 1. Xác thực Secret API Key SePay (ưu tiên SystemSetting('platform_sepay_config') rồi fallback config)
        $sepayConfig = \App\Models\SystemSetting::getPlatformSepayConfig();
        $secret = ! empty($sepayConfig['webhook_secret'])
            ? $sepayConfig['webhook_secret']
            : (! empty($sepayConfig['api_token'])
                ? $sepayConfig['api_token']
                : (config('sepay.webhook_secret')
                    ?: config('services.sepay.webhook_secret')
                    ?: config('services.sepay.api_key')
                    ?: ''));

        $headerKey = $request->header('SePay-Api-Key') 
            ?? $request->header('X-SePay-Api-Key') 
            ?? $request->header('sepay-api-key')
            ?? $request->bearerToken();

        $authHeader = $request->header('Authorization');
        if (! $headerKey && $authHeader) {
            if (preg_match('/(?:Apikey|Bearer)\s+(.+)/i', $authHeader, $matches)) {
                $headerKey = trim($matches[1]);
            } else {
                $headerKey = trim($authHeader);
            }
        }

        if (empty($secret) || empty($headerKey) || ! hash_equals((string) $secret, (string) $headerKey)) {
            Log::warning('SePay Webhook unauthorized attempt', [
                'ip'             => $request->ip(),
                'has_header_key' => ! empty($headerKey),
            ]);

            return response()->json([
                'success' => false,
                'error'   => 'Unauthorized',
                'message' => 'Mã xác thực Webhook không hợp lệ.',
            ], 401);
        }

        $payload = $request->all();
        $transferType = strtolower(trim((string) ($payload['transferType'] ?? '')));
        if ($transferType !== 'in') {
            return response()->json([
                'success' => true,
                'ignored' => true,
                'message' => 'Ignored non-inbound transfer.',
            ], 200);
        }

        $sepayTxId = (string) ($payload['id'] ?? $payload['transaction_id'] ?? '');
        $content = (string) ($payload['content'] ?? $payload['description'] ?? '');
        $transferAmount = (float) ($payload['transferAmount'] ?? $payload['amount'] ?? 0);

        return DB::transaction(function () use ($request, $payload, $sepayTxId, $content, $transferAmount) {
            // 2. Idempotency Check chống trùng lặp giao dịch
            if (! empty($sepayTxId) && SepayTransaction::where('sepay_transaction_id', $sepayTxId)->lockForUpdate()->exists()) {
                return response()->json([
                    'success' => true,
                    'message' => 'already_processed',
                    'code'    => 'ALREADY_PROCESSED',
                ], 200);
            }

            // 3. Phân loại nội dung chuyển khoản
            // 3a. Hóa đơn gói cước SaaS: FIXSUB{id}
            if (preg_match('/FIXSUB(\d+)/i', $content, $matches)) {
                $invoiceId = (int) $matches[1];
                $refCode = 'FIXSUB' . $invoiceId;

                $invoice = SaasInvoice::where(function ($q) use ($invoiceId, $refCode) {
                        $q->where('id', $invoiceId)
                          ->orWhere('reference_code', $refCode);
                    })
                    ->lockForUpdate()
                    ->first();

                if (! $invoice) {
                    Log::warning("SePay webhook invoice not found: {$refCode}", $payload);

                    return response()->json([
                        'success' => false,
                        'message' => 'Invoice not found',
                    ], 200);
                }

                if ($invoice->status === 'paid') {
                    return response()->json([
                        'success' => true,
                        'message' => 'Invoice already paid',
                    ], 200);
                }

                if ($transferAmount < (float) $invoice->amount) {
                    Log::error("SePay webhook underpaid for invoice {$invoiceId}: expected {$invoice->amount}, got {$transferAmount}");

                    return response()->json([
                        'success' => false,
                        'error'   => 'Amount insufficient',
                        'message' => 'Số tiền chuyển khoản không đủ giá trị hóa đơn.',
                    ], 422);
                }

                $invoice->update([
                    'status'  => 'paid',
                    'paid_at' => now(),
                ]);

                SepayTransaction::create([
                    'sepay_transaction_id' => $sepayTxId ?: ('TXN_' . uniqid()),
                    'saas_invoice_id'      => $invoice->id,
                    'reference_code'       => $invoice->reference_code,
                    'amount'               => $transferAmount,
                    'accumulated'          => $payload['accumulated'] ?? null,
                    'account_number'       => $payload['accountNumber'] ?? null,
                    'transaction_content'  => $content,
                    'bank_brand'           => $payload['gateway'] ?? $payload['bank_brand'] ?? null,
                    'gateway'              => $payload['gateway'] ?? null,
                    'transaction_date'     => $payload['transactionDate'] ?? now(),
                    'raw_payload'          => $payload,
                ]);

                $tenant = Tenant::where('id', $invoice->tenant_id)->lockForUpdate()->first();
                if ($tenant) {
                    $daysToAdd = ($invoice->billing_cycle === 'yearly') ? 365 : 30;
                    $baseDate = ($tenant->expires_at && $tenant->expires_at->isFuture())
                        ? $tenant->expires_at
                        : now();

                    $newExpiresAt = $baseDate->copy()->addDays($daysToAdd);

                    $tenant->update([
                        'plan'            => $invoice->plan_id,
                        'current_plan_id' => $invoice->plan_id,
                        'billing_cycle'   => $invoice->billing_cycle,
                        'expires_at'      => $newExpiresAt,
                        'status'          => 'active',
                    ]);
                }

                $planLabel = strtoupper((string) $invoice->plan_id);
                $formattedAmount = number_format((float) $transferAmount, 0, ',', '.') . ' ₫';
                $storeDisplayName = $tenant?->name ?? "Tenant #{$invoice->tenant_id}";
                $storeCode = (string) ($tenant?->code ?? $invoice->reference_code);

                // 1. Thông báo cấp Nền tảng cho FIXO Super Admin (tenant_id = null, target_role = 'super_admin')
                $platformNotif = Notification::create([
                    'tenant_id'   => null,
                    'user_id'     => null,
                    'branch_id'   => null,
                    'target_role' => 'super_admin',
                    'type'        => 'saas_payment_received',
                    'title'       => 'Thanh toán gói cước SaaS thành công',
                    'message'     => "Gian hàng {$storeDisplayName} vừa thanh toán hóa đơn {$invoice->reference_code} ({$formattedAmount}) cho gói {$planLabel}.",
                    'severity'    => 'success',
                    'is_read'     => false,
                ]);

                // 2. Thông báo xác nhận gia hạn gói cước cho Chủ tiệm của Gian hàng đích
                $owner = $tenant
                    ? User::withoutGlobalScope(TenantScope::class)
                        ->where('tenant_id', $tenant->id)
                        ->where('role', 'admin')
                        ->orderBy('id')
                        ->first()
                    : null;

                $ownerNotif = null;
                if ($tenant) {
                    $ownerNotif = Notification::create([
                        'tenant_id'   => $tenant->id,
                        'user_id'     => $owner?->id,
                        'branch_id'   => $owner?->branch_id,
                        'target_role' => 'admin',
                        'type'        => 'saas_subscription_renewed',
                        'title'       => 'Gia hạn gói cước thành công',
                        'message'     => "Hóa đơn {$invoice->reference_code} ({$formattedAmount}) đã được xác nhận. Gian hàng {$tenant->name} đã được kích hoạt gói {$planLabel}.",
                        'severity'    => 'success',
                        'is_read'     => false,
                    ]);
                }

                $eventTimestamp = now()->toIso8601String();
                DB::afterCommit(function () use ($platformNotif, $ownerNotif, $tenant, $owner, $storeCode, $eventTimestamp) {
                    try {
                        OrderOperationalEvent::dispatch(
                            $platformNotif->id,
                            0,
                            $storeCode,
                            $platformNotif->title,
                            $platformNotif->message,
                            'success',
                            $eventTimestamp,
                            '/platform/billing',
                            null,
                            'super_admin',
                            null,
                            'saas_payment_received',
                            'platform.saas_payment_received',
                            null
                        );

                        if ($ownerNotif) {
                            $resolvedOwnerTenantId = $ownerNotif->tenant_id !== null
                                ? (int) $ownerNotif->tenant_id
                                : ($tenant?->id !== null ? (int) $tenant->id : null);

                            OrderOperationalEvent::dispatch(
                                $ownerNotif->id,
                                0,
                                $storeCode,
                                $ownerNotif->title,
                                $ownerNotif->message,
                                'success',
                                $eventTimestamp,
                                '/subscription',
                                $owner?->branch_id !== null ? (int) $owner->branch_id : null,
                                'admin',
                                $owner?->id !== null ? (int) $owner->id : null,
                                'saas_subscription_renewed',
                                'tenant.saas_subscription_renewed',
                                $resolvedOwnerTenantId
                            );
                        }
                    } catch (\Throwable) {
                        // Không làm ảnh hưởng phản hồi webhook SePay nếu tiến trình broadcast gặp sự cố
                    }
                });

                return response()->json([
                    'success' => true,
                    'message' => 'Subscription activated successfully',
                ], 200);
            }

            // 3b. Giao dịch có mã đơn sửa chữa FX... -> Bỏ qua tự động đối soát, để CSKH duyệt tại quầy
            if (preg_match('/(FX[A-Za-z0-9\-]+)/i', $content, $fxMatches)) {
                $fxCode = strtoupper(trim($fxMatches[1]));
                Log::info("SePay webhook received repair order transaction (manual CSKH approval required): {$content}", $payload);

                if (! empty($sepayTxId)) {
                    SepayTransaction::create([
                        'sepay_transaction_id' => $sepayTxId,
                        'reference_code'       => $fxCode,
                        'amount'               => $transferAmount,
                        'accumulated'          => $payload['accumulated'] ?? null,
                        'account_number'       => $payload['accountNumber'] ?? null,
                        'transaction_content'  => $content,
                        'bank_brand'           => $payload['gateway'] ?? $payload['bank_brand'] ?? null,
                        'gateway'              => $payload['gateway'] ?? null,
                        'transaction_date'     => $payload['transactionDate'] ?? now(),
                        'raw_payload'          => $payload,
                    ]);
                }

                return response()->json([
                    'success' => true,
                    'message' => 'Store repair orders are approved manually by CSKH.',
                ], 200);
            }

            // 3c. Không nhận diện được mã
            Log::warning("SePay webhook unrecognized reference: {$content}", $payload);
            if (! empty($sepayTxId)) {
                SepayTransaction::create([
                    'sepay_transaction_id' => $sepayTxId,
                    'reference_code'       => 'UNRECOGNIZED',
                    'amount'               => $transferAmount,
                    'accumulated'          => $payload['accumulated'] ?? null,
                    'account_number'       => $payload['accountNumber'] ?? null,
                    'transaction_content'  => $content,
                    'bank_brand'           => $payload['gateway'] ?? $payload['bank_brand'] ?? null,
                    'gateway'              => $payload['gateway'] ?? null,
                    'transaction_date'     => $payload['transactionDate'] ?? now(),
                    'raw_payload'          => $payload,
                ]);
            }

            return response()->json([
                'success' => false,
                'message' => 'Unrecognized reference code',
            ], 200);
        });
    }
}
