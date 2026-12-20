<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class TelegramService
{
    public function sendMessage(
        string $message,
        ?string $chatId = null,
        string $parseMode = 'HTML'
    ): void {
        $token = (string) config('services.telegram.bot_token');
        $targetChatId = (string) ($chatId ?? config('services.telegram.chat_id'));

        if ($token === '' || $targetChatId === '') {
            throw new RuntimeException('Konfigurasi TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diisi.');
        }

        $url = "https://api.telegram.org/bot{$token}/sendMessage";

        $response = Http::timeout(15)->post($url, [
            'chat_id' => $targetChatId,
            'text' => $message,
            'parse_mode' => $parseMode,
            'disable_web_page_preview' => true,
        ]);

        if ($response->failed()) {
            Log::error('Gagal mengirim pesan Telegram', [
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            throw new RuntimeException(
                'Telegram API mengembalikan error HTTP ' . $response->status()
            );
        }

        $json = $response->json();
        if (is_array($json) && ($json['ok'] ?? false) !== true) {
            Log::error('Telegram API mengembalikan status gagal', [
                'response' => $json,
            ]);

            throw new RuntimeException(
                'Telegram API gagal: ' . (string) ($json['description'] ?? 'Unknown error')
            );
        }
    }
}
