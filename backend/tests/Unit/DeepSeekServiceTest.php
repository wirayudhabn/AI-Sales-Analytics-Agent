<?php

namespace Tests\Unit;

use App\Services\DeepSeekService;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DeepSeekServiceTest extends TestCase
{
  public function test_it_sends_chat_request_with_deepseek_configuration(): void
  {
    config([
      'services.deepseek.api_key' => 'test-key',
      'services.deepseek.base_url' => 'https://api.deepseek.test/chat/completions',
      'services.deepseek.model' => 'deepseek-chat',
      'services.deepseek.timeout' => 15,
    ]);

    Http::fake([
      'https://api.deepseek.test/chat/completions' => Http::response([
        'choices' => [
          ['message' => ['role' => 'assistant', 'content' => 'Halo']],
        ],
      ], 200),
    ]);

    $response = app(DeepSeekService::class)->chat([
      ['role' => 'user', 'content' => 'Halo'],
    ]);

    $this->assertSame('Halo', $response['content']);
    Http::assertSent(function ($request): bool {
      return $request->url() === 'https://api.deepseek.test/chat/completions'
        && $request->hasHeader('Authorization', 'Bearer test-key')
        && $request['model'] === 'deepseek-chat'
        && $request['stream'] === false;
    });
  }

  public function test_it_sends_tools_when_provided(): void
  {
    config([
      'services.deepseek.api_key' => 'test-key',
      'services.deepseek.base_url' => 'https://api.deepseek.test/chat/completions',
    ]);

    Http::fake([
      '*' => Http::response([
        'choices' => [
          ['message' => ['role' => 'assistant', 'content' => null, 'tool_calls' => []]],
        ],
      ], 200),
    ]);

    app(DeepSeekService::class)->chat(
      [['role' => 'user', 'content' => 'Ringkasan penjualan']],
      [['type' => 'function', 'function' => ['name' => 'get_sales_summary']]]
    );

    Http::assertSent(function ($request): bool {
      return $request['tool_choice'] === 'auto'
        && $request['tools'][0]['function']['name'] === 'get_sales_summary';
    });
  }

  public function test_it_includes_the_api_error_message(): void
  {
    config([
      'services.deepseek.api_key' => 'test-key',
      'services.deepseek.base_url' => 'https://api.deepseek.test/chat/completions',
    ]);

    Http::fake([
      '*' => Http::response([
        'error' => ['message' => 'Invalid request schema'],
      ], 400),
    ]);

    try {
      app(DeepSeekService::class)->chat([
        ['role' => 'user', 'content' => 'Halo'],
      ]);
      $this->fail('Expected DeepSeek request to fail.');
    } catch (\RuntimeException $e) {
      $this->assertStringContainsString('Invalid request schema', $e->getMessage());
    }
  }
}
