<?php

namespace App\Http\Controllers;

use App\Exceptions\QuotaExceededException;
use App\Models\AgentConversation;
use App\Services\AiQuotaService;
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
    private readonly DeepSeekService $deepSeekService,
    private readonly AiQuotaService $quotaService
  ) {}

  /**
   * GET /api/v1/agent/quota
   */
  public function quotaStatus(Request $request): JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();

    if ($forbidden = $this->ensureOwnerRole($user)) {
      return $forbidden;
    }

    $userId = (string) ($user['id'] ?? $user['_id'] ?? $user->id ?? '');

    return response()->json([
      'quota' => $this->quotaService->getQuotaStatus($userId),
    ], 200);
  }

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

    $reservation = null;
    $accumulatedUsage = [
      'input_cache_hit' => 0,
      'input_cache_miss' => 0,
      'output' => 0,
      'total_tokens' => 0,
    ];

    try {
      $userId = (string) ($user['id'] ?? $user['_id'] ?? $user->id ?? '');
      $messageText = trim((string) $request->input('message'));
      $this->quotaService->validateInputLength($messageText);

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

      $tz = (string) config('iris_quota.timezone', 'Asia/Makassar');
      $today = Carbon::now($tz)->toDateString();

      // Hemat token: pertanyaan cepat "Penjualan hari ini" langsung dari DB tanpa memanggil AI
      if ($this->isDirectTodaySalesQuery($messageText)) {
        $reportPayload = $this->analyticsService->getSalesReportData($today, $today);
        $finalReplyText = $this->buildDirectTodayNarrative($reportPayload);

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'agent',
          'text' => $finalReplyText,
          'report' => $reportPayload,
          'function_call' => [
            'id' => null,
            'name' => 'get_sales_report',
            'arguments' => ['start_date' => $today, 'end_date' => $today],
            'result' => $reportPayload,
          ],
          'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];

        if (empty($conversation->title)) {
          $conversation->title = 'Laporan Penjualan Hari Ini';
        }

        $conversation->messages = $existingMessages;
        $conversation->last_message_at = now();
        $conversation->save();

        return response()->json([
          'reply' => $finalReplyText,
          'session_id' => $sessionId,
          'title' => $conversation->title,
          'report' => $reportPayload,
          'function_call_executed' => null,
          'usage' => $accumulatedUsage,
          'quota' => $this->quotaService->getQuotaStatus($userId),
        ], 200);
      }

      $deepSeekMessages = $this->buildDeepSeekMessages($existingMessages, $today);
      array_unshift($deepSeekMessages, [
        'role' => 'system',
        'content' => $this->buildSystemPrompt(),
      ]);

      $estimatedInput = $this->estimateInputTokens($deepSeekMessages);
      $reservation = $this->quotaService->reserveForRequest($userId, $estimatedInput);

      $response = $this->deepSeekService->chat(
        $deepSeekMessages,
        $this->buildAnalyticsTools()
      );
      $this->accumulateUsage($accumulatedUsage, $response['usage'] ?? null);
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
        $modelToolPayload = $this->summarizeToolResultForModel($functionName, $toolResult);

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
          'content' => json_encode($modelToolPayload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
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
        $this->accumulateUsage($accumulatedUsage, $secondResponse['usage'] ?? null);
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
        $titleRes = $this->generateSessionTitle($messageText);
        $conversation->title = $titleRes['title'];
        $this->accumulateUsage($accumulatedUsage, $titleRes['usage']);
      }

      $conversation->messages = $existingMessages;
      $conversation->last_message_at = now();
      $conversation->save();

      $quotaSnapshot = $this->quotaService->settleReservation($userId, $reservation, $accumulatedUsage);
      $reservation = null;

      return response()->json([
        'reply' => $finalReplyText,
        'session_id' => $sessionId,
        'title' => $conversation->title,
        'report' => $reportPayload,
        'function_call_executed' => $executedPayload,
        'usage' => $accumulatedUsage,
        'quota' => $quotaSnapshot,
      ], 200);
    } catch (QuotaExceededException $e) {
      return response()->json($e->toResponseArray(), 429);
    } catch (Throwable $e) {
      Log::error('Agent chat error', [
        'message' => $e->getMessage(),
        'trace' => $e->getTraceAsString(),
      ]);

      return response()->json([
        'success' => false,
        'message' => 'Terjadi kesalahan internal pada server',
      ], 500);
    } finally {
      if ($reservation !== null && isset($userId)) {
        $this->quotaService->settleReservation($userId, $reservation, $accumulatedUsage);
      }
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

    try {
      $this->quotaService->validateInputLength($messageText);
    } catch (QuotaExceededException $e) {
      return response()->json($e->toResponseArray(), 429);
    }

    $tz = (string) config('iris_quota.timezone', 'Asia/Makassar');
    $today = Carbon::now($tz)->toDateString();
    $isDirectToday = $this->isDirectTodaySalesQuery($messageText);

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

    $reservation = null;
    $deepSeekMessages = [];
    $estimatedInput = 0;

    if (! $isDirectToday) {
      $deepSeekMessages = $this->buildDeepSeekMessages($existingMessages, $today);
      array_unshift($deepSeekMessages, [
        'role' => 'system',
        'content' => $this->buildSystemPrompt(),
      ]);

      try {
        $estimatedInput = $this->estimateInputTokens($deepSeekMessages);
        $reservation = $this->quotaService->reserveForRequest($userId, $estimatedInput);
      } catch (QuotaExceededException $e) {
        return response()->json($e->toResponseArray(), 429);
      }
    }

    return new StreamedResponse(function () use (
      $userId,
      $messageText,
      $sessionId,
      $today,
      $isDirectToday,
      $conversation,
      $existingMessages,
      $deepSeekMessages,
      $estimatedInput,
      &$reservation
    ): void {
      $emit = static function (string $event, array $data): void {
        echo "event: {$event}\n";
        echo 'data: ' . json_encode($data, JSON_UNESCAPED_UNICODE) . "\n\n";
        if (ob_get_level() > 0) {
          @ob_flush();
        }
        @flush();
      };

      $accumulatedUsage = [
        'input_cache_hit' => 0,
        'input_cache_miss' => 0,
        'output' => 0,
        'total_tokens' => 0,
      ];
      $streamedChars = 0;

      try {
        if ($isDirectToday) {
          $emit('status', ['message' => 'Mengambil data penjualan...']);
          $reportPayload = $this->analyticsService->getSalesReportData($today, $today);
          $finalReplyText = $this->buildDirectTodayNarrative($reportPayload);

          $emit('report', ['report' => $reportPayload]);
          $emit('delta', ['text' => $finalReplyText]);

          $existingMessages[] = [
            '_id' => (string) new ObjectId(),
            'sender' => 'agent',
            'text' => $finalReplyText,
            'report' => $reportPayload,
            'function_call' => [
              'id' => null,
              'name' => 'get_sales_report',
              'arguments' => ['start_date' => $today, 'end_date' => $today],
              'result' => $reportPayload,
            ],
            'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
          ];

          if (empty($conversation->title)) {
            $conversation->title = 'Laporan Penjualan Hari Ini';
          }

          $conversation->messages = $existingMessages;
          $conversation->last_message_at = now();
          $conversation->save();

          $emit('done', [
            'session_id' => $sessionId,
            'title' => $conversation->title,
            'reply' => $finalReplyText,
            'report' => $reportPayload,
            'quota' => $this->quotaService->getQuotaStatus($userId),
          ]);

          return;
        }

        $emit('status', ['message' => 'Memahami pertanyaan...']);

        $streamedPass1 = '';
        $response = $this->deepSeekService->streamChat(
          $deepSeekMessages,
          $this->buildAnalyticsTools(),
          function (string $chunk) use ($emit, &$streamedPass1, &$streamedChars): void {
            $streamedPass1 .= $chunk;
            $streamedChars += mb_strlen($chunk, 'UTF-8');
            $emit('delta', ['text' => $chunk]);
          }
        );
        $this->accumulateUsage($accumulatedUsage, $response['usage'] ?? null);
        if (connection_aborted()) {
          return;
        }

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
          $modelToolPayload = $this->summarizeToolResultForModel($functionName, $toolResult);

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
            'content' => json_encode($modelToolPayload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
          ];
          if ($reportPayload !== null) {
            $followUpMessages[] = [
              'role' => 'system',
              'content' => $this->buildReportNarrativeInstruction(),
            ];
          }

          $streamedPass2 = '';
          $secondResp = $this->deepSeekService->streamChat(
            $followUpMessages,
            [],
            function (string $chunk) use ($emit, &$streamedPass2, &$streamedChars): void {
              $streamedPass2 .= $chunk;
              $streamedChars += mb_strlen($chunk, 'UTF-8');
              $emit('delta', ['text' => $chunk]);
            }
          );
          $this->accumulateUsage($accumulatedUsage, $secondResp['usage'] ?? null);
          if (connection_aborted()) {
            return;
          }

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
          $titleRes = $this->generateSessionTitle($messageText);
          $conversation->title = $titleRes['title'];
          $this->accumulateUsage($accumulatedUsage, $titleRes['usage']);
        }

        if (connection_aborted()) {
          return;
        }

        // Fallback estimasi jika provider stream tidak menyertakan field usage
        if ($accumulatedUsage['total_tokens'] === 0 && $streamedChars > 0) {
          $estOut = max(1, (int) ceil($streamedChars / 4));
          $accumulatedUsage['input_cache_miss'] = $estimatedInput ?? 300;
          $accumulatedUsage['output'] = $estOut;
          $accumulatedUsage['total_tokens'] = $accumulatedUsage['input_cache_miss'] + $estOut;
        }

        $conversation->messages = $existingMessages;
        $conversation->last_message_at = now();
        $conversation->save();

        $quotaSnapshot = null;
        if ($reservation !== null) {
          $quotaSnapshot = $this->quotaService->settleReservation($userId, $reservation, $accumulatedUsage);
          $reservation = null;
        }

        $emit('done', [
          'session_id' => $sessionId,
          'title' => $conversation->title,
          'reply' => $finalReplyText,
          'report' => $reportPayload,
          'quota' => $quotaSnapshot ?? $this->quotaService->getQuotaStatus($userId),
        ]);
      } catch (Throwable $e) {
        Log::error('Agent chat stream error', [
          'message' => $e->getMessage(),
        ]);

        $quotaSnapshot = null;
        if ($reservation !== null) {
          if ($accumulatedUsage['output'] === 0 && $streamedChars > 0) {
            $estOut = max(1, (int) ceil($streamedChars / 4));
            $accumulatedUsage['output'] = $estOut;
            $accumulatedUsage['input_cache_miss'] = max(
              $accumulatedUsage['input_cache_miss'],
              $estimatedInput
            );
            $accumulatedUsage['total_tokens'] += $estOut;
          }
          $quotaSnapshot = $this->quotaService->settleReservation($userId, $reservation, $accumulatedUsage);
          $reservation = null;
        }

        $emit('error', [
          'message' => $e->getMessage() !== '' ? $e->getMessage() : 'Terjadi kesalahan internal pada server',
          'quota' => $quotaSnapshot ?? $this->quotaService->getQuotaStatus($userId),
        ]);
      } finally {
        if ($reservation !== null) {
          if ($accumulatedUsage['output'] === 0 && $streamedChars > 0) {
            $estOut = max(1, (int) ceil($streamedChars / 4));
            if ($accumulatedUsage['total_tokens'] === 0) {
              $accumulatedUsage['input_cache_miss'] = $estimatedInput;
              $accumulatedUsage['total_tokens'] += $estimatedInput;
            }
            $accumulatedUsage['output'] = $estOut;
            $accumulatedUsage['total_tokens'] += $estOut;
          }
          $this->quotaService->settleReservation($userId, $reservation, $accumulatedUsage);
          $reservation = null;
        }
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
   * Kirim maksimal 6 pesan terakhir untuk menghemat token.
   *
   * @param  array<int, array<string, mixed>>  $messages
   * @return array<int, array{role: string, content: string}>
   */
  private function buildDeepSeekMessages(array $messages, string $today = ''): array
  {
    $maxHistory = max(1, (int) config('iris_quota.limits.max_history_messages', 6));
    $windowed = count($messages) > $maxHistory ? array_slice($messages, -$maxHistory) : $messages;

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

    if ($today !== '' && ! empty($deepSeekMessages)) {
      $lastIdx = count($deepSeekMessages) - 1;
      if ($deepSeekMessages[$lastIdx]['role'] === 'user') {
        $deepSeekMessages[$lastIdx]['content'] .= "\n[Konteks: Tanggal hari ini {$today} WITA]";
      }
    }

    return $deepSeekMessages;
  }

  /**
   * Generate judul sesi singkat (4-6 kata) dari pesan pertama user dan kembalikan usage-nya.
   *
   * @return array{title: string, usage: array<string, mixed>|null}
   */
  private function generateSessionTitle(string $messageText): array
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
      $usage = is_array($response['usage'] ?? null) ? $response['usage'] : null;

      if ($generated !== '') {
        return [
          'title' => Str::limit($generated, 100, ''),
          'usage' => $usage,
        ];
      }

      return [
        'title' => $fallback !== '' ? $fallback : 'Percakapan Baru',
        'usage' => $usage,
      ];
    } catch (Throwable $e) {
      Log::warning('Failed to generate session title', [
        'message' => $e->getMessage(),
      ]);
    }

    return [
      'title' => $fallback !== '' ? $fallback : 'Percakapan Baru',
      'usage' => null,
    ];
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

  /**
   * System prompt singkat & statis agar selalu kena prefix cache hit DeepSeek.
   */
  private function buildSystemPrompt(): string
  {
    return "Kamu adalah asisten AI analitik penjualan untuk pemilik kafe (owner). " .
      "Jawab dalam Bahasa Indonesia yang jelas, ramah, akurat, dan ringkas. " .
      "Jangan menyebut dirimu sebagai Iris atau menggunakan nama Iris. " .
      "Aturan:\n" .
      "1. Gunakan function tool bila membutuhkan data penjualan aktual; jangan mengarang angka.\n" .
      "2. Untuk laporan/ringkasan penjualan suatu periode, gunakan get_sales_report.\n" .
      "3. Untuk pertanyaan spesifik (jam tersibuk, margin rendah, perbandingan, tren, anomali), gunakan tool spesifik yang sesuai.\n" .
      "4. Pertanyaan umum dijawab sebagai teks Markdown biasa tanpa format laporan.\n" .
      "5. Gunakan Bahasa Indonesia sederhana dan sapa pemilik kafe dengan kata 'kamu', bukan 'Anda'.";
  }

  /**
   * @param  array{input_cache_hit: int, input_cache_miss: int, output: int, total_tokens: int}  $target
   * @param  array<string, mixed>|null  $rawUsage
   */
  private function accumulateUsage(array &$target, ?array $rawUsage): void
  {
    $parsed = $this->quotaService->extractUsageTokens($rawUsage);
    $target['input_cache_hit'] += $parsed['input_cache_hit'];
    $target['input_cache_miss'] += $parsed['input_cache_miss'];
    $target['output'] += $parsed['output'];
    $target['total_tokens'] += $parsed['total_tokens'];
  }

  /**
   * @param  array<int, array<string, mixed>>  $messages
   */
  private function estimateInputTokens(array $messages): int
  {
    $chars = 0;
    foreach ($messages as $msg) {
      $chars += mb_strlen((string) ($msg['content'] ?? ''), 'UTF-8');
    }

    return max(150, (int) ceil($chars / 3) + 120);
  }

  /**
   * @param  array<string, mixed>  $toolResult
   * @return array<string, mixed>
   */
  private function summarizeToolResultForModel(string $functionName, array $toolResult): array
  {
    if ($functionName === 'get_sales_report') {
      return [
        'title' => $toolResult['title'] ?? null,
        'period' => $toolResult['period'] ?? null,
        'is_empty' => $toolResult['is_empty'] ?? false,
        'kpi' => $toolResult['kpi'] ?? null,
        'comparison' => $toolResult['comparison'] ?? null,
        'top_products' => $toolResult['top_products'] ?? [],
        'table_summary' => $toolResult['table_summary'] ?? null,
      ];
    }

    return $toolResult;
  }

  private function isDirectTodaySalesQuery(string $messageText): bool
  {
    $normalized = Str::lower(trim($messageText));
    $normalized = rtrim($normalized, "?!. ");

    return in_array($normalized, [
      'penjualan hari ini',
      'laporan penjualan hari ini',
      'omzet hari ini',
      'ringkasan penjualan hari ini',
    ], true);
  }

  /**
   * @param  array<string, mixed>  $report
   */
  private function buildDirectTodayNarrative(array $report): string
  {
    $kpi = is_array($report['kpi'] ?? null) ? $report['kpi'] : [];
    $trx = (int) ($kpi['total_transactions'] ?? 0);
    $qty = (int) ($kpi['total_qty'] ?? 0);
    $omzet = number_format((float) ($kpi['total_omzet'] ?? 0), 0, ',', '.');

    if ($trx === 0) {
      return "### Kesimpulan\nBelum ada transaksi penjualan yang tercatat hari ini.\n\n"
        . "### Saran Tindakan\n- Pastikan aplikasi kasir terhubung dan transaksi telah disinkronkan.\n"
        . "- Cek kembali laporan setelah transaksi pertama masuk.";
    }

    $topName = (string) ($kpi['top_product']['product_name'] ?? '-');
    $topQty = (int) ($kpi['top_product']['total_qty'] ?? 0);
    $comp = is_array($report['comparison'] ?? null) ? $report['comparison'] : null;
    $compText = $comp !== null
      ? ' (' . (((float) ($comp['omzet_percentage'] ?? 0)) >= 0 ? '+' : '')
        . number_format((float) ($comp['omzet_percentage'] ?? 0), 1, '.', '') . '% dibanding kemarin)'
      : '';

    return "### Kesimpulan\nTotal penjualan hari ini mencapai **Rp{$omzet}**{$compText} dari **{$trx} transaksi** ({$qty} item terjual).\n\n"
      . "### Insight\n- Produk paling laris hari ini adalah **{$topName}** sebanyak {$topQty} item.\n"
      . "- Data diambil langsung dari transaksi terbaru tanpa pemakaian kuota AI.\n\n"
      . "### Saran Tindakan\n- Pantau stok bahan baku untuk **{$topName}** agar tetap tersedia di jam ramai.\n"
      . "- Klik chip pertanyaan lanjutan di bawah untuk analisis jam tersibuk atau perbandingan detail.";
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
