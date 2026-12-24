<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class OrderController extends Controller
{
  /**
   * GET /api/v1/orders
   * Mengambil riwayat seluruh pesanan dengan filter rentang tanggal dan pagination (Khusus Owner)
   */
  public function index(Request $request)
  {
    $user = auth()->user();

    // 1. Cek role (Hanya owner dan validator yang diizinkan)
    if (!$user || !in_array($user->role, ['owner', 'validator'])) {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner atau validator',
      ], 403);
    }

    // 2. Validasi query parameters (422 jika format tidak valid)
    $validator = Validator::make($request->query(), [
      'start_date'      => 'nullable|date_format:Y-m-d',
      'end_date'        => 'nullable|date_format:Y-m-d|after_or_equal:start_date',
      'deletion_status' => 'nullable|in:all,all_requests,pending,approved,rejected,active',
      'page'            => 'nullable|integer|min:1',
      'limit'           => 'nullable|integer|min:1|max:100',
    ], [
      'start_date.date_format'   => 'start_date harus menggunakan format YYYY-MM-DD',
      'end_date.date_format'     => 'end_date harus menggunakan format YYYY-MM-DD',
      'end_date.after_or_equal'  => 'end_date tidak boleh lebih awal dari start_date',
      'page.integer'             => 'page harus berupa angka bulat',
      'page.min'                 => 'page minimal bernilai 1',
      'limit.integer'            => 'limit harus berupa angka bulat',
      'limit.min'                => 'limit minimal bernilai 1',
      'limit.max'                => 'limit maksimal bernilai 100',
    ]);

    if ($validator->fails()) {
      $errors = [];
      foreach ($validator->errors()->messages() as $field => $messages) {
        foreach ($messages as $msg) {
          $errors[] = [
            'field'   => $field,
            'message' => $msg,
          ];
        }
      }

      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors'  => $errors,
      ], 422);
    }

    // 3. Query ke MongoDB (mengambil semua source: 'pos' maupun 'generator')
    $query = Order::query();

    if ($request->filled('start_date')) {
      $startDate = Carbon::createFromFormat('Y-m-d', $request->query('start_date'))->startOfDay();
      $query->where('transaction_time', '>=', $startDate);
    }

    if ($request->filled('end_date')) {
      $endDate = Carbon::createFromFormat('Y-m-d', $request->query('end_date'))->endOfDay();
      $query->where('transaction_time', '<=', $endDate);
    }

    $deletionStatus = $request->query('deletion_status', 'all');
    if ($deletionStatus === 'active') {
      $query->where(function ($q) {
        $q->whereNull('deletion_status')
          ->orWhere('deletion_status', '!=', 'approved');
      });
    } elseif ($deletionStatus === 'all_requests') {
      $query->whereIn('deletion_status', ['pending', 'approved', 'rejected']);
    } elseif (in_array($deletionStatus, ['pending', 'approved', 'rejected'])) {
      $query->where('deletion_status', $deletionStatus);
    }

    // Urutkan dari transaksi terbaru ke terlama
    $query->orderBy('transaction_time', 'desc');

    // 4. Pagination manual / Laravel Paginator disesuaikan dengan format response Swagger
    $page  = (int) $request->query('page', 1);
    $limit = (int) $request->query('limit', 10);

    $paginator = $query->paginate($limit, ['*'], 'page', $page);
    $items = collect($paginator->items());
    $cashierNames = $this->resolveCashierNames($items);

    $formattedOrders = $items->map(function ($order) use ($cashierNames) {
      return $this->formatOrderResponse($order, $cashierNames);
    })->values();

    return response()->json([
      'data' => $formattedOrders,
      'pagination' => [
        'page'        => $paginator->currentPage(),
        'limit'       => $paginator->perPage(),
        'total_items' => $paginator->total(),
        'total_pages' => $paginator->lastPage(),
      ],
    ], 200);
  }

  /**
   * PATCH /api/v1/validator/orders/{id}/validate
   * Validator atau Owner menyetujui/menolak permintaan hapus transaksi (soft delete)
   */
  public function validateDeletion(Request $request, string $id)
  {
    $user = auth()->user();

    if (!$user || !in_array($user->role, ['validator', 'owner'])) {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh validator atau owner',
      ], 403);
    }

    $validator = Validator::make($request->all(), [
      'action' => 'required|in:approve,reject',
      'note'   => 'nullable|string|max:500',
    ], [
      'action.required' => 'action wajib diisi',
      'action.in'       => 'action harus bernilai approve atau reject',
      'note.max'        => 'note maksimal 500 karakter',
    ]);

    if ($validator->fails()) {
      $errors = [];
      foreach ($validator->errors()->messages() as $field => $messages) {
        foreach ($messages as $msg) {
          $errors[] = [
            'field'   => $field,
            'message' => $msg,
          ];
        }
      }

      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors'  => $errors,
      ], 422);
    }

    $order = Order::find($id);
    if (!$order) {
      return response()->json([
        'success' => false,
        'message' => 'Transaksi tidak ditemukan',
      ], 404);
    }

    $action = $request->input('action');
    $note = $request->filled('note') ? trim((string) $request->input('note')) : null;

    if ($action === 'approve') {
      $order->deletion_status = 'approved';
      $order->deleted_at = Carbon::now();
    } else {
      $order->deletion_status = 'rejected';
      $order->deleted_at = null;
    }

    $order->validated_by = (string) $user->_id;
    $order->validated_at = Carbon::now();
    $order->validator_note = $note;
    $order->save();

    $cashierNames = $this->resolveCashierNames(collect([$order]));

    return response()->json([
      'message' => $action === 'approve'
        ? 'Permintaan hapus disetujui (transaksi di-soft-delete)'
        : 'Permintaan hapus ditolak',
      'data' => $this->formatOrderResponse($order, $cashierNames),
    ], 200);
  }

  /**
   * GET /api/v1/orders/cashier-closing
   * Rekap closingan orderan per kasir (hanya owner & validator)
   */
  public function cashierClosing(Request $request)
  {
    $user = auth()->user();

    if (!$user || !in_array($user->role, ['owner', 'validator'])) {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner atau validator',
      ], 403);
    }

    $validator = Validator::make($request->query(), [
      'date'       => 'nullable|date_format:Y-m-d',
      'start_date' => 'nullable|date_format:Y-m-d',
      'end_date'   => 'nullable|date_format:Y-m-d|after_or_equal:start_date',
    ], [
      'date.date_format'         => 'date harus menggunakan format YYYY-MM-DD',
      'start_date.date_format'   => 'start_date harus menggunakan format YYYY-MM-DD',
      'end_date.date_format'     => 'end_date harus menggunakan format YYYY-MM-DD',
      'end_date.after_or_equal'  => 'end_date tidak boleh lebih awal dari start_date',
    ]);

    if ($validator->fails()) {
      $errors = [];
      foreach ($validator->errors()->messages() as $field => $messages) {
        foreach ($messages as $msg) {
          $errors[] = [
            'field'   => $field,
            'message' => $msg,
          ];
        }
      }

      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors'  => $errors,
      ], 422);
    }

    $today = Carbon::today()->format('Y-m-d');
    $startDateStr = $request->query('start_date') ?: ($request->query('date') ?: $today);
    $endDateStr = $request->query('end_date') ?: ($request->query('date') ?: $today);

    $startDate = Carbon::createFromFormat('Y-m-d', $startDateStr)->startOfDay();
    $endDate = Carbon::createFromFormat('Y-m-d', $endDateStr)->endOfDay();

    $orders = Order::whereBetween('transaction_time', [$startDate, $endDate])->get();

    $cashierIds = $orders->pluck('cashier_id')
      ->filter()
      ->map(fn ($id) => (string) $id)
      ->unique()
      ->values()
      ->all();

    $usersById = empty($cashierIds)
      ? collect()
      : User::whereIn('_id', $cashierIds)
          ->get(['_id', 'name', 'email'])
          ->keyBy(fn ($u) => (string) $u->_id);

    $grouped = [];

    foreach ($orders as $order) {
      $cashierId = (string) ($order->cashier_id ?? 'unknown');
      $userDoc = $usersById->get($cashierId);
      $cashierName = $order->cashier_name
        ?? ($userDoc ? $userDoc->name : null)
        ?? 'Tidak diketahui';
      $email = $userDoc ? $userDoc->email : null;

      if (!isset($grouped[$cashierId])) {
        $grouped[$cashierId] = [
          'cashier_id'           => $cashierId === 'unknown' ? null : $cashierId,
          'cashier_name'         => $cashierName,
          'email'                => $email,
          'total_transactions'   => 0,
          'total_items'          => 0,
          'total_revenue'        => 0.0,
          'tunai'                => 0.0,
          'qris'                 => 0.0,
          'transfer'             => 0.0,
          'void_count'           => 0,
          'pending_delete_count' => 0,
        ];
      }

      $deletionStatus = $order->deletion_status ?? null;
      if ($deletionStatus === 'approved') {
        $grouped[$cashierId]['void_count'] += 1;
        continue;
      }

      if ($deletionStatus === 'pending') {
        $grouped[$cashierId]['pending_delete_count'] += 1;
      }

      $grouped[$cashierId]['total_transactions'] += 1;
      $total = (float) ($order->total ?? 0);
      $grouped[$cashierId]['total_revenue'] += $total;

      $itemsQty = collect($order->items ?? [])->sum(fn ($item) => (int) ($item['qty'] ?? 0));
      $grouped[$cashierId]['total_items'] += $itemsQty;

      $method = strtolower((string) ($order->payment_method ?? ''));
      if (in_array($method, ['tunai', 'qris', 'transfer'], true)) {
        $grouped[$cashierId][$method] += $total;
      }
    }

    $rows = collect(array_values($grouped))
      ->sortByDesc('total_revenue')
      ->values();

    return response()->json([
      'start_date' => $startDateStr,
      'end_date'   => $endDateStr,
      'summary'    => [
        'total_transactions' => $rows->sum('total_transactions'),
        'total_revenue'      => $rows->sum('total_revenue'),
        'active_cashiers'    => $rows->where('total_transactions', '>', 0)->count(),
      ],
      'data' => $rows,
    ], 200);
  }

  /**
   * Helper untuk memastikan format output JSON sesuai dengan skema Swagger
   */
  private function formatOrderResponse(Order $order, array $cashierNames = []): array
  {
    $cashierId = (string) ($order->cashier_id ?? '');
    $cashierName = $order->cashier_name
      ?? ($cashierId !== '' ? ($cashierNames[$cashierId] ?? null) : null)
      ?? 'Tidak diketahui';

    return [
      '_id'                   => (string) $order->_id,
      'transaction_id'        => $order->transaction_id,
      'source'                => $order->source ?? 'pos',
      'cashier_id'            => $order->cashier_id,
      'cashier_name'          => $cashierName,
      'items'                 => $order->items,
      'total'                 => $order->total,
      'payment_method'        => $order->payment_method,
      'transaction_time'      => $order->transaction_time ? $order->transaction_time->toISOString() : null,
      'createdAt'             => $order->createdAt ? $order->createdAt->toISOString() : null,
      'deletion_status'       => $order->deletion_status ?? null,
      'deletion_reason'       => $order->deletion_reason ?? null,
      'deletion_requested_by' => $order->deletion_requested_by ?? null,
      'deletion_requested_at' => $order->deletion_requested_at ? $order->deletion_requested_at->toISOString() : null,
      'validated_by'          => $order->validated_by ?? null,
      'validated_at'          => $order->validated_at ? $order->validated_at->toISOString() : null,
      'validator_note'        => $order->validator_note ?? null,
      'deleted_at'            => $order->deleted_at ? $order->deleted_at->toISOString() : null,
    ];
  }

  private function resolveCashierNames($orders): array
  {
    $ids = collect($orders)
      ->filter(fn ($order) => empty($order->cashier_name) && !empty($order->cashier_id))
      ->pluck('cashier_id')
      ->map(fn ($id) => (string) $id)
      ->unique()
      ->values()
      ->all();

    if (empty($ids)) {
      return [];
    }

    return User::whereIn('_id', $ids)
      ->get(['_id', 'name'])
      ->mapWithKeys(fn ($u) => [(string) $u->_id => $u->name])
      ->all();
  }
}
