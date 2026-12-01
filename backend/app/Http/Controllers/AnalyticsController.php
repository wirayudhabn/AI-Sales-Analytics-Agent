<?php

namespace App\Http\Controllers;

use App\Services\AnalyticsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Throwable;

class AnalyticsController extends Controller
{
  private const CATEGORIES = ['Kopi', 'Minuman', 'Makanan', 'Snack', 'Dessert'];
  private const INTERVALS = ['daily', 'weekly', 'monthly'];

  public function __construct(
    private readonly AnalyticsService $analyticsService
  ) {}

  public function summary(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      return response()->json(
        $this->analyticsService->getSalesSummary(
          (string) $request->query('start_date'),
          (string) $request->query('end_date')
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics summary error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function bestSelling(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
      'limit' => ['nullable', 'integer', 'min:1', 'max:100'],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
      'limit.integer' => 'limit harus berupa bilangan bulat',
      'limit.min' => 'limit minimal 1',
      'limit.max' => 'limit maksimal 100',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      $limit = $request->filled('limit') ? (int) $request->query('limit') : 5;

      return response()->json(
        $this->analyticsService->getBestSellingProducts(
          (string) $request->query('start_date'),
          (string) $request->query('end_date'),
          $limit
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics best-selling error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function lowMargin(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
      'threshold' => ['nullable', 'numeric', 'min:0', 'max:1'],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
      'threshold.numeric' => 'threshold harus berupa angka desimal',
      'threshold.min' => 'threshold minimal 0',
      'threshold.max' => 'threshold maksimal 1',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      $threshold = $request->filled('threshold') ? (float) $request->query('threshold') : 0.15;

      return response()->json(
        $this->analyticsService->getLowMarginProducts(
          (string) $request->query('start_date'),
          (string) $request->query('end_date'),
          $threshold
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics low-margin error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function salesByCategory(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      return response()->json(
        $this->analyticsService->getSalesByCategory(
          (string) $request->query('start_date'),
          (string) $request->query('end_date')
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics sales-by-category error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function trend(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $allowedCategories = implode(',', self::CATEGORIES);
    $allowedIntervals = implode(',', self::INTERVALS);

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
      'interval' => ['nullable', 'string', 'in:' . $allowedIntervals],
      'product_id' => ['nullable', 'string'],
      'category' => ['nullable', 'string', 'in:' . $allowedCategories],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
      'interval.in' => 'interval harus salah satu dari daily, weekly, monthly',
      'category.in' => 'category harus salah satu dari Kopi, Minuman, Makanan, Snack, Dessert',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      return response()->json(
        $this->analyticsService->getSalesTrend(
          (string) $request->query('start_date'),
          (string) $request->query('end_date'),
          $request->filled('interval') ? (string) $request->query('interval') : 'weekly',
          $request->filled('product_id') ? (string) $request->query('product_id') : null,
          $request->filled('category') ? (string) $request->query('category') : null
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics trend error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function peakHours(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'start_date' => ['required', 'date_format:Y-m-d'],
      'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
    ], [
      'start_date.required' => 'start_date wajib diisi',
      'start_date.date_format' => 'start_date harus berformat YYYY-MM-DD',
      'end_date.required' => 'end_date wajib diisi',
      'end_date.date_format' => 'end_date harus berformat YYYY-MM-DD',
      'end_date.after_or_equal' => 'end_date tidak boleh lebih awal dari start_date',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      return response()->json(
        $this->analyticsService->getPeakHours(
          (string) $request->query('start_date'),
          (string) $request->query('end_date')
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics peak-hours error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function compare(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'period1_start' => ['required', 'date_format:Y-m-d'],
      'period1_end' => ['required', 'date_format:Y-m-d', 'after_or_equal:period1_start'],
      'period2_start' => ['required', 'date_format:Y-m-d'],
      'period2_end' => ['required', 'date_format:Y-m-d', 'after_or_equal:period2_start'],
    ], [
      'period1_start.required' => 'period1_start wajib diisi',
      'period1_start.date_format' => 'period1_start harus berformat YYYY-MM-DD',
      'period1_end.required' => 'period1_end wajib diisi',
      'period1_end.date_format' => 'period1_end harus berformat YYYY-MM-DD',
      'period1_end.after_or_equal' => 'period1_end tidak boleh lebih awal dari period1_start',
      'period2_start.required' => 'period2_start wajib diisi',
      'period2_start.date_format' => 'period2_start harus berformat YYYY-MM-DD',
      'period2_end.required' => 'period2_end wajib diisi',
      'period2_end.date_format' => 'period2_end harus berformat YYYY-MM-DD',
      'period2_end.after_or_equal' => 'period2_end tidak boleh lebih awal dari period2_start',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    try {
      return response()->json(
        $this->analyticsService->comparePeriods(
          (string) $request->query('period1_start'),
          (string) $request->query('period1_end'),
          (string) $request->query('period2_start'),
          (string) $request->query('period2_end')
        ),
        200
      );
    } catch (Throwable $e) {
      Log::error('Analytics compare error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  public function anomalies(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwnerRole($request)) {
      return $forbidden;
    }

    try {
      return response()->json($this->analyticsService->detectSalesAnomalies(), 200);
    } catch (Throwable $e) {
      Log::error('Analytics anomalies error', ['message' => $e->getMessage()]);
      return $this->serverErrorResponse();
    }
  }

  private function ensureOwnerRole(Request $request): ?JsonResponse
  {
    $user = $request->attributes->get('jwt_user') ?? $request->user();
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

  private function serverErrorResponse(): JsonResponse
  {
    return response()->json([
      'success' => false,
      'message' => 'Terjadi kesalahan internal pada server',
    ], 500);
  }
}
