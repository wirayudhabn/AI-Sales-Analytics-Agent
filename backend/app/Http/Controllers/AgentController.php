<?php

namespace App\Http\Controllers;

use App\Models\AgentConversation;
use App\Services\AnalyticsService;
use App\Services\DeepSeekService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use MongoDB\BSON\ObjectId;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class AgentController extends Controller
{
  private const CATEGORIES = ['Kopi', 'Minuman', 'Makanan', 'Snack', 'Dessert'];
  private const INTERVALS = ['daily', 'weekly', 'monthly'];

  public function __construct(
    private readonly AnalyticsService $analyticsService,
    private readonly DeepSeekService $deepSeekService
  ) {}

  /**
   * POST /api/v1/agent/chat
   */
  public function chat(Request $request): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'message' => ['required', 'string', 'min:1'],
      'session_id' => ['nullable', 'string', 'max:100'],
    ], [
      'message.required' => 'message wajib diisi',
      'message.string' => 'message harus berupa teks',
      'session_id.string' => 'session_id harus berupa string',
      'session_id.max' => 'session_id maksimal 100 karakter',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      $userId = (string) ($user['id'] ?? $user['_id'] ?? $user->id ?? '');
      $messageText = trim((string) $request->input('message'));
      $sessionId = $request->filled('session_id')
        ? (string) $request->input('session_id')
        : 'sess-' . Str::lower(Str::random(12));

      $conversation = AgentConversation::firstOrCreate(
        [
          'session_id' => $sessionId,
          'user_id' => $userId,
        ],
        [
          'messages' => [],
        ]
      );

      $existingMessages = is_array($conversation->messages) ? $conversation->messages : [];

      $existingMessages[] = [
        '_id' => (string) new ObjectId(),
        'sender' => 'user',
        'text' => $messageText,
        'function_call' => null,
        'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
      ];

      $deepSeekMessages = $this->buildDeepSeekMessages($existingMessages);
      $today = Carbon::now(config('app.timezone', 'Asia/Makassar'))->toDateString();

      array_unshift($deepSeekMessages, [
        'role' => 'system',
        'content' => $this->buildSystemPrompt($today),
      ]);

      $response = $this->deepSeekService->chat(
        $deepSeekMessages,
        $this->buildAnalyticsTools()
      );
      $toolCall = $this->extractToolCall($response);

      $executedPayload = null;
      $reportPayload = null;
      $finalReplyText = '';

      if (is_array($toolCall)) {
        $function = is_array($toolCall['function'] ?? null) ? $toolCall['function'] : [];
        $functionName = (string) ($function['name'] ?? '');
        $args = json_decode((string) ($function['arguments'] ?? '{}'), true);
        $args = is_array($args) ? $args : [];
        $toolResult = $this->executeAnalyticsFunction($functionName, $args);
        $reportPayload = $this->resolveStructuredReport($functionName, $args, $toolResult);

        $executedPayload = [
          'name' => $functionName,
          'arguments' => $args,
          'result' => $toolResult,
        ];

        $followUpMessages = $deepSeekMessages;
        $followUpMessages[] = [
          'role' => 'assistant',
          'content' => $response['content'] ?? null,
          'tool_calls' => [$toolCall],
        ];
        $followUpMessages[] = [
          'role' => 'tool',
          'tool_call_id' => (string) ($toolCall['id'] ?? ''),
          'content' => json_encode($toolResult, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        ];
        if ($reportPayload !== null) {
          $followUpMessages[] = [
            'role' => 'system',
            'content' => $this->buildReportNarrativeInstruction(),
          ];
        }

        $secondResponse = $this->deepSeekService->chat(
          $followUpMessages,
          []
        );
        $extractedSecondText = trim((string) ($secondResponse['content'] ?? ''));
        $finalReplyText = $extractedSecondText !== ''
          ? $extractedSecondText
          : $this->formatFallbackSummary($functionName, $toolResult);

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'agent',
          'text' => $finalReplyText,
          'report' => $reportPayload,
          'function_call' => [
            'id' => $toolCall['id'] ?? null,
            'name' => $functionName,
            'arguments' => $args,
            'result' => $toolResult,
          ],
          'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
      } else {
        $finalReplyText = trim((string) ($response['content'] ?? ''));

        if ($finalReplyText === '') {
          $finalReplyText = 'Maaf, saya belum dapat menghasilkan jawaban untuk pertanyaan tersebut.';
        }

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'agent',
          'text' => $finalReplyText,
          'report' => null,
          'function_call' => null,
          'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
      }

      if (empty($conversation->title)) {
        $conversation->title = $this->generateSessionTitle($messageText);
      }

      $conversation->messages = $existingMessages;
      $conversation->last_message_at = now();
      $conversation->save();

      return response()->json([
        'reply' => $finalReplyText,
        'session_id' => $sessionId,
        'title' => $conversation->title,
        'report' => $reportPayload,
        'function_call_executed' => $executedPayload,
      ], 200);
    } catch (Throwable $e) {
      Log::error('Agent chat error', [
        'message' => $e->getMessage(),
        'trace' => $e->getTraceAsString(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    }
  }

  /**
   * POST /api/v1/agent/chat/stream
   * Streaming SSE: indikator proses, payload laporan tervalidasi, dan delta teks narasi AI.
   */
  public function chatStream(Request $request): JsonResponse|StreamedResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'message' => ['required', 'string', 'min:1'],
      'session_id' => ['nullable', 'string', 'max:100'],
    ], [
      'message.required' => 'message wajib diisi',
      'message.string' => 'message harus berupa teks',
      'session_id.string' => 'session_id harus berupa string',
      'session_id.max' => 'session_id maksimal 100 karakter',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    $userId = (string) ($user['id'] ?? $user['_id'] ?? $user->id ?? '');
    $messageText = trim((string) $request->input('message'));
    $sessionId = $request->filled('session_id')
      ? (string) $request->input('session_id')
      : 'sess-' . Str::lower(Str::random(12));

    return new StreamedResponse(function () use ($userId, $messageText, $sessionId): void {
      $emit = static function (string $event, array $data): void {
        echo "event: {$event}\n";
        echo 'data: ' . json_encode($data, JSON_UNESCAPED_UNICODE) . "\n\n";
        if (ob_get_level() > 0) {
          @ob_flush();
        }
        @flush();
      };

      try {
        $emit('status', ['message' => 'Memahami pertanyaan...']);

        $conversation = AgentConversation::firstOrCreate(
          [
            'session_id' => $sessionId,
            'user_id' => $userId,
          ],
          [
            'messages' => [],
          ]
        );

        $existingMessages = is_array($conversation->messages) ? $conversation->messages : [];

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'user',
          'text' => $messageText,
          'function_call' => null,
          'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];

        $deepSeekMessages = $this->buildDeepSeekMessages($existingMessages);
        $today = Carbon::now(config('app.timezone', 'Asia/Makassar'))->toDateString();

        array_unshift($deepSeekMessages, [
          'role' => 'system',
          'content' => $this->buildSystemPrompt($today),
        ]);

        $streamedPass1 = '';
        $response = $this->deepSeekService->streamChat(
          $deepSeekMessages,
          $this->buildAnalyticsTools(),
          function (string $chunk) use ($emit, &$streamedPass1): void {
            $streamedPass1 .= $chunk;
            $emit('delta', ['text' => $chunk]);
          }
        );

        $toolCall = $this->extractToolCall($response);
        $reportPayload = null;
        $finalReplyText = '';

        if (is_array($toolCall)) {
          $function = is_array($toolCall['function'] ?? null) ? $toolCall['function'] : [];
          $functionName = (string) ($function['name'] ?? '');
          $args = json_decode((string) ($function['arguments'] ?? '{}'), true);
          $args = is_array($args) ? $args : [];

          $statusLabel = in_array($functionName, ['get_sales_report', 'get_sales_summary', 'get_best_selling_products'], true)
            ? 'Mengambil data penjualan...'
            : 'Menganalisis data transaksi...';
          $emit('status', ['message' => $statusLabel]);

          $toolResult = $this->executeAnalyticsFunction($functionName, $args);
          $reportPayload = $this->resolveStructuredReport($functionName, $args, $toolResult);

          if ($reportPayload !== null) {
            $emit('report', ['report' => $reportPayload]);
          }

          $emit('status', ['message' => 'Menyusun ringkasan...']);

          $followUpMessages = $deepSeekMessages;
          $followUpMessages[] = [
            'role' => 'assistant',
            'content' => $response['content'] ?? null,
            'tool_calls' => [$toolCall],
          ];
          $followUpMessages[] = [
            'role' => 'tool',
            'tool_call_id' => (string) ($toolCall['id'] ?? ''),
            'content' => json_encode($toolResult, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
          ];
          if ($reportPayload !== null) {
            $followUpMessages[] = [
              'role' => 'system',
              'content' => $this->buildReportNarrativeInstruction(),
            ];
          }

          $streamedPass2 = '';
          $this->deepSeekService->streamChat(
            $followUpMessages,
            [],
            function (string $chunk) use ($emit, &$streamedPass2): void {
              $streamedPass2 .= $chunk;
              $emit('delta', ['text' => $chunk]);
            }
          );

          $finalReplyText = trim($streamedPass2);
          if ($finalReplyText === '') {
            $finalReplyText = $this->formatFallbackSummary($functionName, $toolResult);
            $emit('delta', ['text' => $finalReplyText]);
          }

          $existingMessages[] = [
            '_id' => (string) new ObjectId(),
            'sender' => 'agent',
            'text' => $finalReplyText,
            'report' => $reportPayload,
            'function_call' => [
              'id' => $toolCall['id'] ?? null,
              'name' => $functionName,
              'arguments' => $args,
              'result' => $toolResult,
            ],
            'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
          ];
        } else {
          $finalReplyText = trim($streamedPass1 !== '' ? $streamedPass1 : (string) ($response['content'] ?? ''));

          if ($finalReplyText === '') {
            $finalReplyText = 'Maaf, saya belum dapat menghasilkan jawaban untuk pertanyaan tersebut.';
            $emit('delta', ['text' => $finalReplyText]);
          }

          $existingMessages[] = [
            '_id' => (string) new ObjectId(),
            'sender' => 'agent',
            'text' => $finalReplyText,
            'report' => null,
            'function_call' => null,
            'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
          ];
        }

        if (empty($conversation->title)) {
          $conversation->title = $this->generateSessionTitle($messageText);
        }

        $conversation->messages = $existingMessages;
        $conversation->last_message_at = now();
        $conversation->save();

        $emit('done', [
          'session_id' => $sessionId,
          'title' => $conversation->title,
          'reply' => $finalReplyText,
          'report' => $reportPayload,
        ]);
      } catch (Throwable $e) {
        Log::error('Agent chat stream error', [
          'message' => $e->getMessage(),
        ]);

        $emit('error', [
          'message' => $e->getMessage() !== '' ? $e->getMessage() : 'Terjadi kesalahan internal pada server',
        ]);
      }
    }, 200, [
      'Content-Type' => 'text/event-stream; charset=utf-8',
      'Cache-Control' => 'no-cache, no-store, must-revalidate',
      'Connection' => 'keep-alive',
      'X-Accel-Buffering' => 'no',
    ]);
  }

  /**
   * GET /api/v1/agent/history?session_id=...
   */
  public function history(Request $request): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'session_id' => ['required', 'string', 'max:100'],
    ], [
      'session_id.required' => 'session_id wajib diisi',
      'session_id.string' => 'session_id harus berupa string',
      'session_id.max' => 'session_id maksimal 100 karakter',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      $userId = (string) ($user['id'] ?? $user['_id'] ?? $user->id ?? '');
      $sessionId = (string) $request->query('session_id');

      $conversation = AgentConversation::where('session_id', $sessionId)
        ->where('user_id', $userId)
        ->first();

      if (! $conversation) {
        return response()->json([
          'success' => false,
          'message' => "Sesi percakapan dengan session_id {$sessionId} tidak ditemukan",
        ], 404);
      }

      $messages = collect(is_array($conversation->messages) ? $conversation->messages : [])
        ->map(function (array $msg) {
          $fc = $msg['function_call'] ?? null;

          return [
            '_id' => (string) ($msg['_id'] ?? new ObjectId()),
            'sender' => $msg['sender'] ?? 'user',
            'text' => $msg['text'] ?? '',
            'report' => is_array($msg['report'] ?? null) ? $msg['report'] : null,
            'function_call' => is_array($fc)
              ? [
                'name' => $fc['name'] ?? null,
                'arguments' => $fc['arguments'] ?? [],
              ]
              : null,
            'timestamp' => $msg['timestamp'] ?? now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
          ];
        })
        ->values()
        ->all();

      return response()->json([
        'session_id' => $conversation->session_id,
        'title' => $conversation->title ?: 'Percakapan Baru',
        'messages' => $messages,
      ], 200);
    } catch (Throwable $e) {
      Log::error('Agent history error', [
        'message' => $e->getMessage(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    }
  }

  /**
   * GET /api/v1/agent/sessions
   * Mengembalikan daftar seluruh sesi percakapan milik owner yang sedang login.
   */
  public function sessions(Request $request): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    try {
      $conversations = AgentConversation::where('user_id', (string) $user->_id)
        ->orderBy('last_message_at', 'desc')
        ->orderBy('updatedAt', 'desc')
        ->get(['session_id', 'title', 'last_message_at', 'updatedAt', 'messages']);

      $sessions = $conversations->map(function (AgentConversation $conv) {
        $messages = is_array($conv->messages) ? $conv->messages : [];
        $lastMessage = ! empty($messages) ? end($messages) : null;
        $lastText = is_array($lastMessage) ? trim((string) ($lastMessage['text'] ?? '')) : '';
        $preview = $lastText !== '' ? Str::limit($lastText, 60) : '';

        $updatedAt = $conv->last_message_at ?? $conv->updatedAt ?? $conv->createdAt;
        $updatedAtIso = $updatedAt instanceof Carbon
          ? $updatedAt->utc()->format('Y-m-d\TH:i:s.v\Z')
          : (string) ($updatedAt ?? now()->utc()->format('Y-m-d\TH:i:s.v\Z'));

        return [
          'session_id' => $conv->session_id,
          'title' => $conv->title ?: 'Percakapan Baru',
          'last_message_preview' => $preview,
          'updated_at' => $updatedAtIso,
        ];
      })->values()->all();

      return response()->json([
        'sessions' => $sessions,
      ], 200);
    } catch (Throwable $e) {
      Log::error('Agent sessions error', [
        'message' => $e->getMessage(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    }
  }

  /**
   * PATCH /api/v1/agent/sessions/{session_id}
   * Mengubah judul sesi percakapan milik owner.
   */
  public function renameSession(Request $request, string $sessionId): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'title' => ['required', 'string', 'min:1', 'max:100'],
    ], [
      'title.required' => 'Judul sesi wajib diisi',
      'title.string' => 'Judul sesi harus berupa teks',
      'title.min' => 'Judul sesi minimal 1 karakter',
      'title.max' => 'Judul sesi maksimal 100 karakter',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      $conversation = AgentConversation::where('user_id', (string) $user->_id)
        ->where('session_id', $sessionId)
        ->first();

      if (! $conversation) {
        return response()->json([
          'success' => false,
          'message' => 'Sesi percakapan tidak ditemukan',
        ], 404);
      }

      $conversation->title = trim((string) $request->input('title'));
      $conversation->save();

      return response()->json([
        'session_id' => $conversation->session_id,
        'title' => $conversation->title,
      ], 200);
    } catch (Throwable $e) {
      Log::error('Agent rename session error', [
        'message' => $e->getMessage(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    }
  }

  /**
   * DELETE /api/v1/agent/sessions/{session_id}
   * Menghapus sesi percakapan milik owner.
   */
  public function deleteSession(Request $request, string $sessionId): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    try {
      $conversation = AgentConversation::where('user_id', (string) $user->_id)
        ->where('session_id', $sessionId)
        ->first();

      if (! $conversation) {
        return response()->json([
          'success' => false,
          'message' => 'Sesi percakapan tidak ditemukan',
        ], 404);
      }

      $conversation->delete();

      return response()->json([
        'success' => true,
        'message' => 'Sesi percakapan berhasil dihapus',
      ], 200);
    } catch (Throwable $e) {
      Log::error('Agent delete session error', [
        'message' => $e->getMessage(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    }
  }

  /**
   * Pastikan hanya role `owner` yang diizinkan.
   */
  private function ensureOwnerRole(mixed $user): ?JsonResponse
  {
    $role = is_array($user)
      ? ($user['role'] ?? null)
      : (is_object($user) ? ($user->role ?? null) : null);

    if ($role !== 'owner') {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner',
      ], 403);
    }

    return null;
  }

  /**
   * Format error validasi agar sesuai skema 422 pada Swagger.
   */
  private function validationErrorResponse($validator): JsonResponse
  {
    $errors = [];

    foreach ($validator->errors()->messages() as $field => $messages) {
      foreach ($messages as $message) {
        $errors[] = [
          'field' => $field,
          'message' => $message,
        ];
      }
    }

    return response()->json([
      'success' => false,
      'message' => 'Validasi gagal',
      'errors' => $errors,
    ], 422);
  }

  /**
   * @param  array<int, array<string, mixed>>  $messages
   * @return array<int, array{role: string, content: string}>
   */
  private function buildDeepSeekMessages(array $messages): array
  {
    $windowed = count($messages) > 25 ? array_slice($messages, -25) : $messages;

    while (! empty($windowed) && ($windowed[0]['sender'] ?? 'user') !== 'user') {
      array_shift($windowed);
    }

    $deepSeekMessages = [];

    foreach ($windowed as $msg) {
      $sender = $msg['sender'] ?? 'user';
      $text = (string) ($msg['text'] ?? '');

      if ($text !== '') {
        $deepSeekMessages[] = [
          'role' => $sender === 'user' ? 'user' : 'assistant',
          'content' => $text,
        ];
      }
    }

    return $deepSeekMessages;
  }

  /**
   * Generate judul sesi singkat (4-6 kata) dari pesan pertama user.
   */
  private function generateSessionTitle(string $messageText): string
  {
    $fallback = Str::limit(trim($messageText), 40, '');

    try {
      $response = $this->deepSeekService->chat([
        [
          'role' => 'user',
          'content' => "Buat judul singkat maksimal 4-6 kata dalam Bahasa Indonesia untuk percakapan yang dimulai dengan pesan berikut. "
            . "Balas hanya dengan judulnya saja tanpa tanda kutip atau tanda baca di akhir:\n\n"
            . $messageText,
        ],
      ], [], 30);

      $generated = trim((string) ($response['content'] ?? ''));
      $generated = trim($generated, "\"'`.");

      if ($generated !== '') {
        return Str::limit($generated, 100, '');
      }
    } catch (Throwable $e) {
      Log::warning('Failed to generate session title', [
        'message' => $e->getMessage(),
      ]);
    }

    return $fallback !== '' ? $fallback : 'Percakapan Baru';
  }

  /**
   * @return array<int, array<string, mixed>>
   */
  private function buildAnalyticsTools(): array
  {
    $dateRangeProperties = [
      'start_date' => [
        'type' => 'string',
        'description' => 'Tanggal awal periode format YYYY-MM-DD',
      ],
      'end_date' => [
        'type' => 'string',
        'description' => 'Tanggal akhir periode format YYYY-MM-DD',
      ],
    ];

    $definitions = [
      [
        'name' => 'get_sales_report',
        'description' => 'Mengambil laporan penjualan terstruktur lengkap (omzet, total item terjual, jumlah transaksi, produk terlaris, perbandingan periode sebelumnya bila tersedia, top 5 produk, dan tabel produk) pada rentang tanggal. Gunakan tool ini untuk pertanyaan laporan atau ringkasan penjualan.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties + [
            'limit' => [
              'type' => 'integer',
              'description' => 'Batas jumlah produk di tabel (default 50)',
            ],
          ],
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_sales_summary',
        'description' => 'Mengambil ringkasan total omzet dan jumlah transaksi pada rentang tanggal.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties,
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_best_selling_products',
        'description' => 'Mengambil daftar produk terlaris berdasarkan jumlah terjual dan pendapatan pada rentang tanggal.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties + [
            'limit' => [
              'type' => 'integer',
              'description' => 'Jumlah produk teratas yang dikembalikan (default 5)',
            ],
          ],
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_low_margin_products',
        'description' => 'Mengambil daftar produk dengan margin rendah atau negatif berdasarkan item yang memiliki cost_at_sale.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties + [
            'threshold' => [
              'type' => 'number',
              'description' => 'Ambang batas margin dalam bentuk desimal, contoh 0.15 untuk 15 persen (default 0.15)',
            ],
          ],
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_sales_by_category',
        'description' => 'Mengambil total pendapatan dan kuantitas terjual untuk setiap kategori produk pada rentang tanggal.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties,
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_sales_trend',
        'description' => 'Mengambil tren penjualan berdasarkan interval daily, weekly, atau monthly dengan filter opsional product_id atau category.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties + [
            'interval' => [
              'type' => 'string',
              'description' => 'Interval agregasi: daily, weekly, atau monthly (default weekly)',
            ],
            'product_id' => [
              'type' => 'string',
              'description' => 'Filter berdasarkan ID produk (opsional)',
            ],
            'category' => [
              'type' => 'string',
              'description' => 'Filter kategori: Kopi, Minuman, Makanan, Snack, Dessert (opsional)',
            ],
          ],
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'get_peak_hours',
        'description' => 'Mengambil distribusi jumlah transaksi dan omzet per jam (00-23) dalam rentang tanggal.',
        'parameters' => [
          'type' => 'object',
          'properties' => $dateRangeProperties,
          'required' => ['start_date', 'end_date'],
        ],
      ],
      [
        'name' => 'compare_periods',
        'description' => 'Membandingkan omzet, jumlah transaksi, dan kuantitas antara dua periode tanggal beserta persentase perubahannya.',
        'parameters' => [
          'type' => 'object',
          'properties' => [
            'period1_start' => ['type' => 'string', 'description' => 'Tanggal awal periode 1 (YYYY-MM-DD)'],
            'period1_end' => ['type' => 'string', 'description' => 'Tanggal akhir periode 1 (YYYY-MM-DD)'],
            'period2_start' => ['type' => 'string', 'description' => 'Tanggal awal periode 2 (YYYY-MM-DD)'],
            'period2_end' => ['type' => 'string', 'description' => 'Tanggal akhir periode 2 (YYYY-MM-DD)'],
          ],
          'required' => ['period1_start', 'period1_end', 'period2_start', 'period2_end'],
        ],
      ],
      [
        'name' => 'detect_sales_anomalies',
        'description' => 'Mendeteksi produk dengan penjualan jauh di atas atau di bawah rata-rata 4 minggu terakhir.',
        'parameters' => [
          'type' => 'object',
          'properties' => new \stdClass(),
        ],
      ],
    ];

    return array_map(
      static fn (array $definition): array => [
        'type' => 'function',
        'function' => $definition,
      ],
      $definitions
    );
  }

  /**
   * @param  array<string, mixed>  $response
   * @return array<string, mixed>|null
   */
  private function extractToolCall(array $response): ?array
  {
    $toolCalls = $response['tool_calls'] ?? null;

    if (! is_array($toolCalls) || ! isset($toolCalls[0]) || ! is_array($toolCalls[0])) {
      return null;
    }

    return $toolCalls[0];
  }

  /**
   * Eksekusi fungsi analitik sesuai nama fungsi dan argumen dari DeepSeek melalui AnalyticsService.
   *
   * @param  array<string, mixed>  $args
   * @return array<string, mixed>
   */
  private function executeAnalyticsFunction(string $name, array $args): array
  {
    $defaultStart = now()->subDays(7)->toDateString();
    $defaultEnd = now()->toDateString();

    $startDate = $this->normalizeDate($args['start_date'] ?? null, $defaultStart);
    $endDate = $this->normalizeDate($args['end_date'] ?? null, $defaultEnd);

    return match ($name) {
      'get_sales_report' => $this->analyticsService->getSalesReportData(
        $startDate,
        $endDate,
        max(1, min(100, (int) ($args['limit'] ?? 50)))
      ),
      'get_sales_summary' => $this->analyticsService->getSalesSummary($startDate, $endDate),
      'get_best_selling_products' => $this->analyticsService->getBestSellingProducts(
        $startDate,
        $endDate,
        max(1, min(100, (int) ($args['limit'] ?? 5)))
      ),
      'get_low_margin_products' => $this->analyticsService->getLowMarginProducts(
        $startDate,
        $endDate,
        isset($args['threshold']) ? (float) $args['threshold'] : 0.15
      ),
      'get_sales_by_category' => $this->analyticsService->getSalesByCategory($startDate, $endDate),
      'get_sales_trend' => $this->analyticsService->getSalesTrend(
        $startDate,
        $endDate,
        in_array($args['interval'] ?? 'weekly', self::INTERVALS, true)
          ? (string) $args['interval']
          : 'weekly',
        isset($args['product_id']) && $args['product_id'] !== ''
          ? (string) $args['product_id']
          : null,
        isset($args['category']) && in_array($args['category'], self::CATEGORIES, true)
          ? (string) $args['category']
          : null
      ),
      'get_peak_hours' => $this->analyticsService->getPeakHours($startDate, $endDate),
      'compare_periods' => $this->analyticsService->comparePeriods(
        $this->normalizeDate($args['period1_start'] ?? null, now()->subDays(14)->toDateString()),
        $this->normalizeDate($args['period1_end'] ?? null, now()->subDays(8)->toDateString()),
        $this->normalizeDate($args['period2_start'] ?? null, now()->subDays(7)->toDateString()),
        $this->normalizeDate($args['period2_end'] ?? null, now()->toDateString())
      ),
      'detect_sales_anomalies' => $this->analyticsService->detectSalesAnomalies(),
      default => [
        'error' => "Fungsi {$name} tidak dikenal",
      ],
    };
  }

  private function normalizeDate(mixed $value, string $fallback): string
  {
    if (! is_string($value) || trim($value) === '') {
      return $fallback;
    }

    try {
      return Carbon::createFromFormat('Y-m-d', trim($value))->toDateString();
    } catch (Throwable) {
      return $fallback;
    }
  }

  private function buildSystemPrompt(string $today): string
  {
    return "Kamu adalah Iris, asisten AI analitik penjualan untuk pemilik usaha kafe (owner). " .
      "Tanggal hari ini adalah {$today} (zona waktu WITA). " .
      "Jawab pertanyaan dalam Bahasa Indonesia yang jelas, ramah, akurat, dan ringkas. " .
      "Aturan penting:\n" .
      "1. Selalu gunakan function tool yang tersedia bila membutuhkan data penjualan aktual; jangan pernah mengarang angka.\n" .
      "2. Untuk pertanyaan laporan/ringkasan penjualan (seperti penjualan hari ini, kemarin, minggu ini, bulan ini, atau omzet & produk terlaris suatu periode), utamakan tool get_sales_report.\n" .
      "3. Untuk pertanyaan spesifik (jam tersibuk, produk margin rendah/kurang laku, perbandingan dua periode, tren, atau anomali), gunakan tool spesifik yang sesuai.\n" .
      "4. Untuk pertanyaan umum/percakapan biasa yang tidak meminta laporan penjualan, jawab langsung sebagai teks Markdown yang rapi tanpa memaksakan format laporan.";
  }

  private function buildReportNarrativeInstruction(): string
  {
    return "Data angka KPI, perbandingan, grafik top 5, dan tabel produk SUDAH ditampilkan secara visual dari JSON backend yang tervalidasi. " .
      "JANGAN mengulang tabel Markdown atau menulis ulang seluruh daftar angka, dan JANGAN mengarang angka di luar data tool.\n" .
      "Tulis hanya narasi dengan persis 3 bagian Markdown berikut:\n" .
      "### Kesimpulan\n" .
      "(1-2 kalimat ringkasan performa utama; gunakan angka yang persis ada pada data tool bila menyebut angka)\n\n" .
      "### Insight\n" .
      "- (maksimal 3 poin insight singkat dan relevan)\n\n" .
      "### Saran Tindakan\n" .
      "- (1-2 poin tindakan konkret untuk pemilik kafe)\n\n" .
      "Jika is_empty bernilai true, sampaikan dengan jujur bahwa belum ada transaksi pada periode tersebut dan berikan 1-2 saran singkat.";
  }

  /**
   * @param  array<string, mixed>  $args
   * @param  array<string, mixed>  $toolResult
   * @return array<string, mixed>|null
   */
  private function resolveStructuredReport(string $functionName, array $args, array $toolResult): ?array
  {
    if ($functionName === 'get_sales_report' && ($toolResult['type'] ?? null) === 'sales_report') {
      return $toolResult;
    }

    if (in_array($functionName, ['get_sales_summary', 'get_best_selling_products'], true)) {
      $defaultDate = Carbon::now(config('app.timezone', 'Asia/Makassar'))->toDateString();
      $startDate = $this->normalizeDate($args['start_date'] ?? null, $defaultDate);
      $endDate = $this->normalizeDate($args['end_date'] ?? null, $defaultDate);

      return $this->analyticsService->getSalesReportData($startDate, $endDate);
    }

    return null;
  }

  /**
   * Fallback ringkasan jika respons kedua DeepSeek kosong.
   *
   * @param  array<string, mixed>  $data
   */
  private function formatFallbackSummary(string $functionName, array $data): string
  {
    if ($functionName === 'get_sales_report') {
      $kpi = is_array($data['kpi'] ?? null) ? $data['kpi'] : [];
      $omzet = number_format((float) ($kpi['total_omzet'] ?? 0), 0, ',', '.');
      $trx = (int) ($kpi['total_transactions'] ?? 0);
      $qty = (int) ($kpi['total_qty'] ?? 0);

      if ($trx === 0) {
        return "### Kesimpulan\nBelum ada transaksi penjualan yang tercatat pada periode ini.";
      }

      return "### Kesimpulan\nTercatat {$trx} transaksi dengan {$qty} item terjual dan total omzet Rp{$omzet}.";
    }

    if ($functionName === 'get_sales_summary') {
      $omzet = number_format((float) ($data['total_omzet'] ?? 0), 0, ',', '.');
      $trx = (int) ($data['total_transactions'] ?? 0);

      return "Ringkasan penjualan: total omzet Rp{$omzet} dari {$trx} transaksi.";
    }

    return 'Data analitik berhasil diambil, namun ringkasan teks otomatis tidak tersedia.';
  }
}
