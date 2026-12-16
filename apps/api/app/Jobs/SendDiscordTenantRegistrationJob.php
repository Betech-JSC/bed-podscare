<?php

namespace App\Jobs;

use App\Services\DiscordNotificationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class SendDiscordTenantRegistrationJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 2;

    public int $timeout = 15;

    /**
     * @param  array<string, mixed>  $tenantData
     * @param  array<string, mixed>  $ownerData
     */
    public function __construct(
        public array $tenantData,
        public array $ownerData
    ) {
    }

    public function handle(DiscordNotificationService $discordService): void
    {
        $discordService->sendTenantRegistrationNotification($this->tenantData, $this->ownerData);
    }
}
