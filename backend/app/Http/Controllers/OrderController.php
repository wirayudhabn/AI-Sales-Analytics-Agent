<?php

namespace App\Http\Controllers;

use App\Models\Order;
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

    // 1. Cek role (Hanya owner yang diizinkan, sesuai spesifikasi 403)
    if (!$user || $user->role !== 'owner') {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner',
      ], 403);
    }

    // 2. Validasi query parameters (422 jika format tidak valid)
    $validator = Validator::make($request->query(), [
      'start_date' => 'nullable|date_format:Y-m-d',
      'end_date'   => 'nullable|date_format:Y-m-d|after_or_equal:start_date',
      'page'       => 'nullable|integer|min:1',
      'limit'      => 'nullable|integer|min:1|max:100',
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

    // Urutkan dari transaksi terbaru ke terlama
    $query->orderBy('transaction_time', 'desc');

    // 4. Pagination manual / Laravel Paginator disesuaikan dengan format response Swagger
    $page  = (int) $request->query('page', 1);
    $limit = (int) $request->query('limit', 10);

    $paginator = $query->paginate($limit, ['*'], 'page', $page);

    $formattedOrders = collect($paginator->items())->map(function ($order) {
      return $this->formatOrderResponse($order);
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
   * Helper untuk memastikan format output JSON sesuai dengan skema Swagger
   */
  private function formatOrderResponse(Order $order): array
  {
    return [
      '_id'              => (string) $order->_id,
      'transaction_id'   => $order->transaction_id,
      'source'           => $order->source ?? 'pos',
      'cashier_id'       => $order->cashier_id,
      'items'            => $order->items,
      'total'            => $order->total,
      'payment_method'   => $order->payment_method,
      'transaction_time' => $order->transaction_time ? $order->transaction_time->toISOString() : null,
      'createdAt'        => $order->createdAt ? $order->createdAt->toISOString() : null,
    ];
  }
}
