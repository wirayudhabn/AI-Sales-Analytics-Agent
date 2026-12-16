<?php

namespace App\Services;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

class DeepSeekService
{
  /**
   * @param  array<int, array<string, mixed>>  $messages
   * @param  array<int, array<string, mixed>>  $tools
   * @return array<string, mixed>
   */
  public function chat(array $messages, array $tools = [], ?int $maxTokens = null): array
  {
    $apiKey = (string) config('services.deepseek.api_key');

    if ($apiKey === '') {
      throw new RuntimeException('DEEPSEEK_API_KEY belum dikonfigurasi.');
    }

    $payload = [
      'model' => (string) config('services.deepseek.model', 'deepseek-chat'),
      'messages' => $messages,
      'stream' => false,
    ];

    if ($tools !== []) {
      $payload['tools'] = $tools;
      $payload['tool_choice'] = 'auto';
    }

    if ($maxTokens !== null) {
      $payload['max_tokens'] = $maxTokens;
    }

    try {
      $response = $this->http()
        ->post((string) config('services.deepseek.base_url'), $payload);
    } catch (Throwable $e) {
      throw new RuntimeException('Tidak dapat terhubung ke DeepSeek.', 0, $e);
    }

    if (! $response->successful()) {
      $error = $response->json('error.message');
      $detail = is_string($error) && $error !== ''
        ? ': ' . $error
        : '';

      throw new RuntimeException(
        'Permintaan DeepSeek gagal dengan status ' . $response->status() . $detail . '.'
      );
    }

    $data = $response->json();
    $choice = is_array($data) ? ($data['choices'][0] ?? null) : null;

    if (! is_array($choice) || ! is_array($choice['message'] ?? null)) {
      throw new RuntimeException('Respons DeepSeek tidak memiliki pesan.');
    }

    return $choice['message'];
  }

  private function http(): PendingRequest
  {
    return Http::acceptJson()
      ->withToken((string) config('services.deepseek.api_key'))
      ->timeout((int) config('services.deepseek.timeout', 30));
  }
}
