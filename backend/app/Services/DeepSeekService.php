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

    $maxOutputCap = (int) config('iris_quota.limits.max_output_tokens', 1500);
    $effectiveMaxTokens = $maxTokens !== null ? min($maxOutputCap, $maxTokens) : $maxOutputCap;

    $payload = [
      'model' => (string) config('services.deepseek.model', 'deepseek-chat'),
      'messages' => $messages,
      'stream' => false,
      'max_tokens' => $effectiveMaxTokens,
    ];

    if ($tools !== []) {
      $payload['tools'] = $tools;
      $payload['tool_choice'] = 'auto';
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

    $message = $choice['message'];
    $message['usage'] = is_array($data['usage'] ?? null) ? $data['usage'] : null;

    return $message;
  }

  /**
   * @param  array<int, array<string, mixed>>  $messages
   * @param  array<int, array<string, mixed>>  $tools
   * @param  callable(string): void|null  $onDelta
   * @return array<string, mixed>
   */
  public function streamChat(
    array $messages,
    array $tools = [],
    ?callable $onDelta = null,
    ?int $maxTokens = null
  ): array {
    $apiKey = (string) config('services.deepseek.api_key');

    if ($apiKey === '') {
      throw new RuntimeException('DEEPSEEK_API_KEY belum dikonfigurasi.');
    }

    $maxOutputCap = (int) config('iris_quota.limits.max_output_tokens', 1500);
    $effectiveMaxTokens = $maxTokens !== null ? min($maxOutputCap, $maxTokens) : $maxOutputCap;

    $payload = [
      'model' => (string) config('services.deepseek.model', 'deepseek-chat'),
      'messages' => $messages,
      'stream' => true,
      'stream_options' => ['include_usage' => true],
      'max_tokens' => $effectiveMaxTokens,
    ];

    if ($tools !== []) {
      $payload['tools'] = $tools;
      $payload['tool_choice'] = 'auto';
    }

    try {
      $response = $this->http()
        ->withOptions(['stream' => true])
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

    $body = $response->toPsrResponse()->getBody();
    $buffer = '';
    $content = '';
    $toolCalls = [];
    $usage = null;

    while (! $body->eof()) {
      if (function_exists('connection_aborted') && connection_aborted()) {
        break;
      }

      $chunk = $body->read(4096);
      if ($chunk === '') {
        continue;
      }

      $buffer .= $chunk;

      while (($pos = strpos($buffer, "\n")) !== false) {
        $line = trim(substr($buffer, 0, $pos));
        $buffer = substr($buffer, $pos + 1);

        if ($line === '' || ! str_starts_with($line, 'data:')) {
          continue;
        }

        $dataStr = trim(substr($line, 5));
        if ($dataStr === '[DONE]') {
          break 2;
        }

        $decoded = json_decode($dataStr, true);
        if (! is_array($decoded)) {
          continue;
        }

        if (isset($decoded['usage']) && is_array($decoded['usage'])) {
          $usage = $decoded['usage'];
        }

        $delta = $decoded['choices'][0]['delta'] ?? null;
        if (! is_array($delta)) {
          continue;
        }

        if (isset($delta['content']) && is_string($delta['content']) && $delta['content'] !== '') {
          $content .= $delta['content'];
          if ($onDelta !== null) {
            $onDelta($delta['content']);
          }
        }

        if (isset($delta['tool_calls']) && is_array($delta['tool_calls'])) {
          foreach ($delta['tool_calls'] as $tc) {
            if (! is_array($tc)) {
              continue;
            }
            $idx = (int) ($tc['index'] ?? 0);
            if (! isset($toolCalls[$idx])) {
              $toolCalls[$idx] = [
                'id' => $tc['id'] ?? '',
                'type' => $tc['type'] ?? 'function',
                'function' => [
                  'name' => '',
                  'arguments' => '',
                ],
              ];
            }
            if (isset($tc['id']) && is_string($tc['id']) && $tc['id'] !== '') {
              $toolCalls[$idx]['id'] = $tc['id'];
            }
            if (isset($tc['function']) && is_array($tc['function'])) {
              if (isset($tc['function']['name']) && is_string($tc['function']['name'])) {
                $toolCalls[$idx]['function']['name'] .= $tc['function']['name'];
              }
              if (isset($tc['function']['arguments']) && is_string($tc['function']['arguments'])) {
                $toolCalls[$idx]['function']['arguments'] .= $tc['function']['arguments'];
              }
            }
          }
        }
      }
    }

    $result = [
      'role' => 'assistant',
      'content' => $content !== '' ? $content : null,
      'usage' => $usage,
    ];

    if ($toolCalls !== []) {
      ksort($toolCalls);
      $result['tool_calls'] = array_values($toolCalls);
    }

    return $result;
  }

  private function http(): PendingRequest
  {
    return Http::acceptJson()
      ->withToken((string) config('services.deepseek.api_key'))
      ->timeout((int) config('services.deepseek.timeout', 30));
  }
}
