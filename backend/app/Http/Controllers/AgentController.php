<?php

namespace App\Http\Controllers;

use App\Models\AgentConversation;
use App\Services\AnalyticsService;
use Carbon\Carbon;
use Gemini\Data\Content;
use Gemini\Data\FunctionCall;
use Gemini\Data\FunctionDeclaration;
use Gemini\Data\FunctionResponse;
use Gemini\Data\GenerationConfig;
use Gemini\Data\Part;
use Gemini\Data\Schema;
use Gemini\Data\Tool;
use Gemini\Enums\DataType;
use Gemini\Enums\Role;
use Gemini\Laravel\Facades\Gemini;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use MongoDB\BSON\ObjectId;
use Throwable;

class AgentController extends Controller
{
  private const MODEL_NAME = 'gemini-2.5-flash';
  private const CATEGORIES = ['Kopi', 'Minuman', 'Makanan', 'Snack', 'Dessert'];
  private const INTERVALS = ['daily', 'weekly', 'monthly'];

  public function __construct(
    private readonly AnalyticsService $analyticsService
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

      $geminiHistory = $this->buildGeminiContents($existingMessages);
      $today = now()->toDateString();

      $model = Gemini::generativeModel(model: self::MODEL_NAME)
        ->withTool($this->buildAnalyticsTool())
        ->withSystemInstruction(
          Content::parse(
            "Kamu adalah asisten AI analitik penjualan untuk pemilik usaha (owner). " .
              "Tanggal hari ini adalah {$today}. " .
              "Jawab pertanyaan seputar omzet, transaksi, produk terlaris, margin produk, kategori, tren, jam sibuk, perbandingan periode, dan anomali penjualan dalam Bahasa Indonesia yang jelas dan ringkas. " .
              "Selalu gunakan function tool yang tersedia bila membutuhkan data penjualan aktual; jangan mengarang angka."
          )
        );

      $response = $model->generateContent(...$geminiHistory);

      // Ambil FunctionCall beserta objek Content asli agar thoughtSignature tetap terjaga
      [$functionCall, $modelContent, $thoughtSignature] = $this->extractFunctionCallWithContent($response);

      $executedPayload = null;
      $finalReplyText = '';

      if ($functionCall instanceof FunctionCall && $modelContent instanceof Content) {
        $args = is_array($functionCall->args) ? $functionCall->args : [];
        $toolResult = $this->executeAnalyticsFunction($functionCall->name, $args);

        $executedPayload = [
          'name' => $functionCall->name,
          'arguments' => $args,
          'result' => $toolResult,
        ];

        $followUpContents = $this->buildGeminiContents($existingMessages);

        // Gunakan Content asli dari respons Gemini (mempertahankan thoughtSignature)
        $followUpContents[] = $modelContent;

        // Kirim hasil eksekusi function beserta ID FunctionCall
        $followUpContents[] = new Content(
          parts: [
            new Part(
              functionResponse: new FunctionResponse(
                name: $functionCall->name,
                response: $toolResult,
                id: $functionCall->id ?? null,
              )
            ),
          ],
          role: Role::USER,
        );

        $secondResponse = $model->generateContent(...$followUpContents);
        $extractedSecondText = $this->extractText($secondResponse);
        $finalReplyText = $extractedSecondText !== ''
          ? $extractedSecondText
          : $this->formatFallbackSummary($functionCall->name, $toolResult);

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'agent',
          'text' => $finalReplyText,
          'function_call' => [
            'id' => $functionCall->id ?? null,
            'name' => $functionCall->name,
            'arguments' => $args,
            'result' => $toolResult,
            'thought_signature' => $thoughtSignature,
          ],
          'timestamp' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
      } else {
        $finalReplyText = $this->extractText($response);

        if ($finalReplyText === '') {
          $finalReplyText = 'Maaf, saya belum dapat menghasilkan jawaban untuk pertanyaan tersebut.';
        }

        $existingMessages[] = [
          '_id' => (string) new ObjectId(),
          'sender' => 'agent',
          'text' => $finalReplyText,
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
   * Susun riwayat percakapan menjadi objek Content untuk Gemini,
   * termasuk merekonstruksi riwayat FunctionCall & FunctionResponse jika tersimpan.
   *
   * @param  array<int, array<string, mixed>>  $messages
   * @return array<int, Content>
   */
  private function buildGeminiContents(array $messages): array
  {
    // Sliding window maksimal 25 pesan terakhir agar hemat token
    $windowed = count($messages) > 25 ? array_slice($messages, -25) : $messages;

    // Pastikan window selalu dimulai dari pesan 'user' agar pasangan FunctionCall & FunctionResponse tidak terpotong
    while (! empty($windowed) && ($windowed[0]['sender'] ?? 'user') !== 'user') {
      array_shift($windowed);
    }

    $contents = [];

    foreach ($windowed as $msg) {
      $sender = $msg['sender'] ?? 'user';
      $text = (string) ($msg['text'] ?? '');
      $fc = $msg['function_call'] ?? null;

      if ($sender === 'user') {
        if ($text !== '') {
          $contents[] = new Content(
            parts: [new Part(text: $text)],
            role: Role::USER,
          );
        }
        continue;
      }

      // Jika pesan agent sebelumnya melibatkan Function Calling dan memiliki result tersimpan,
      // rekonstruksi urutan: Model(FunctionCall) -> User(FunctionResponse) -> Model(Text)
      if (is_array($fc) && ! empty($fc['name']) && array_key_exists('result', $fc)) {
        $callPartArgs = [
          'functionCall' => new FunctionCall(
            name: (string) $fc['name'],
            args: is_array($fc['arguments'] ?? null) ? $fc['arguments'] : [],
            id: $fc['id'] ?? null,
          ),
        ];

        if (! empty($fc['thought_signature'])) {
          $callPartArgs['thoughtSignature'] = $fc['thought_signature'];
        }

        $contents[] = new Content(
          parts: [new Part(...$callPartArgs)],
          role: Role::MODEL,
        );

        $contents[] = new Content(
          parts: [
            new Part(
              functionResponse: new FunctionResponse(
                name: (string) $fc['name'],
                response: is_array($fc['result']) ? $fc['result'] : ['result' => $fc['result']],
                id: $fc['id'] ?? null,
              )
            ),
          ],
          role: Role::USER,
        );
      }

      if ($text !== '') {
        $contents[] = new Content(
          parts: [new Part(text: $text)],
          role: Role::MODEL,
        );
      }
    }

    return $contents;
  }

  /**
   * Generate judul sesi singkat (4-6 kata) dari pesan pertama user.
   */
  private function generateSessionTitle(string $messageText): string
  {
    $fallback = Str::limit(trim($messageText), 40, '');

    try {
      $response = Gemini::generativeModel(self::MODEL_NAME)
        ->withGenerationConfig(new GenerationConfig(maxOutputTokens: 30))
        ->generateContent(
          "Buat judul singkat maksimal 4-6 kata dalam Bahasa Indonesia untuk percakapan yang dimulai dengan pesan berikut. "
          . "Balas hanya dengan judulnya saja tanpa tanda kutip atau tanda baca di akhir:\n\n"
          . $messageText
        );

      $generated = trim($this->extractText($response));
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
   * Ambil FunctionCall, objek Content asli dari Gemini, serta thoughtSignature-nya.
   *
   * @return array{0: ?FunctionCall, 1: ?Content, 2: ?string}
   */
  private function extractFunctionCallWithContent($response): array
  {
    foreach ($response->candidates ?? [] as $candidate) {
      foreach ($candidate->content->parts ?? [] as $part) {
        if (($part->functionCall ?? null) instanceof FunctionCall) {
          $thoughtSignature = $part->thoughtSignature ?? null;

          return [
            $part->functionCall,
            $candidate->content,
            is_string($thoughtSignature) ? $thoughtSignature : null,
          ];
        }
      }
    }

    return [null, null, null];
  }

  /**
   * Ambil teks dari seluruh part di candidates secara aman.
   */
  private function extractText($response): string
  {
    $texts = [];
    $candidates = $response->candidates ?? [];

    foreach ($candidates as $candidate) {
      $parts = $candidate->content->parts ?? [];

      foreach ($parts as $part) {
        if (isset($part->text) && is_string($part->text) && $part->text !== '') {
          $texts[] = $part->text;
        }
      }
    }

    return trim(implode("\n", $texts));
  }

  /**
   * Deklarasi seluruh fungsi analitik untuk Gemini Function Calling.
   */
  private function buildAnalyticsTool(): Tool
  {
    $dateRangeProperties = [
      'start_date' => new Schema(
        type: DataType::STRING,
        description: 'Tanggal awal periode format YYYY-MM-DD'
      ),
      'end_date' => new Schema(
        type: DataType::STRING,
        description: 'Tanggal akhir periode format YYYY-MM-DD'
      ),
    ];

    $declarations = [
      new FunctionDeclaration(
        name: 'get_sales_summary',
        description: 'Mengambil ringkasan total omzet dan jumlah transaksi pada rentang tanggal.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties,
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'get_best_selling_products',
        description: 'Mengambil daftar produk terlaris berdasarkan jumlah terjual dan pendapatan pada rentang tanggal.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties + [
            'limit' => new Schema(
              type: DataType::INTEGER,
              description: 'Jumlah produk teratas yang dikembalikan (default 5)'
            ),
          ],
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'get_low_margin_products',
        description: 'Mengambil daftar produk dengan margin rendah atau negatif berdasarkan item yang memiliki cost_at_sale.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties + [
            'threshold' => new Schema(
              type: DataType::NUMBER,
              description: 'Ambang batas margin dalam bentuk desimal, contoh 0.15 untuk 15 persen (default 0.15)'
            ),
          ],
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'get_sales_by_category',
        description: 'Mengambil total pendapatan dan kuantitas terjual untuk setiap kategori produk pada rentang tanggal.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties,
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'get_sales_trend',
        description: 'Mengambil tren penjualan berdasarkan interval daily, weekly, atau monthly dengan filter opsional product_id atau category.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties + [
            'interval' => new Schema(
              type: DataType::STRING,
              description: 'Interval agregasi: daily, weekly, atau monthly (default weekly)'
            ),
            'product_id' => new Schema(
              type: DataType::STRING,
              description: 'Filter berdasarkan ID produk (opsional)'
            ),
            'category' => new Schema(
              type: DataType::STRING,
              description: 'Filter kategori: Kopi, Minuman, Makanan, Snack, Dessert (opsional)'
            ),
          ],
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'get_peak_hours',
        description: 'Mengambil distribusi jumlah transaksi dan omzet per jam (00-23) dalam rentang tanggal.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: $dateRangeProperties,
          required: ['start_date', 'end_date']
        )
      ),
      new FunctionDeclaration(
        name: 'compare_periods',
        description: 'Membandingkan omzet, jumlah transaksi, dan kuantitas antara dua periode tanggal beserta persentase perubahannya.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: [
            'period1_start' => new Schema(type: DataType::STRING, description: 'Tanggal awal periode 1 (YYYY-MM-DD)'),
            'period1_end' => new Schema(type: DataType::STRING, description: 'Tanggal akhir periode 1 (YYYY-MM-DD)'),
            'period2_start' => new Schema(type: DataType::STRING, description: 'Tanggal awal periode 2 (YYYY-MM-DD)'),
            'period2_end' => new Schema(type: DataType::STRING, description: 'Tanggal akhir periode 2 (YYYY-MM-DD)'),
          ],
          required: ['period1_start', 'period1_end', 'period2_start', 'period2_end']
        )
      ),
      new FunctionDeclaration(
        name: 'detect_sales_anomalies',
        description: 'Mendeteksi produk dengan penjualan jauh di atas atau di bawah rata-rata 4 minggu terakhir.',
        parameters: new Schema(
          type: DataType::OBJECT,
          properties: [],
        )
      ),
    ];

    return new Tool(functionDeclarations: $declarations);
  }

  /**
   * Eksekusi fungsi analitik sesuai nama fungsi dan argumen dari Gemini melalui AnalyticsService.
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
   * Fallback ringkasan jika respons kedua Gemini kosong.
   *
   * @param  array<string, mixed>  $data
   */
  private function formatFallbackSummary(string $functionName, array $data): string
  {
    if ($functionName === 'get_sales_summary') {
      $omzet = number_format((float) ($data['total_omzet'] ?? 0), 0, ',', '.');
      $trx = (int) ($data['total_transactions'] ?? 0);

      return "Ringkasan penjualan: total omzet Rp{$omzet} dari {$trx} transaksi.";
    }

    return 'Data analitik berhasil diambil, namun ringkasan teks otomatis tidak tersedia.';
  }
}
