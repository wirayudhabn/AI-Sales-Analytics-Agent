<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Models\Product;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Throwable;

class PosOrderController extends Controller
{
  /**
   * POST /api/v1/pos/orders
   * Membuat transaksi baru dari POS
   */
  public function store(Request $request)
  {
    $user = auth()->user();

    // Cek role (hanya cashier dan owner)
    if (!$user || !in_array($user->role, ['cashier', 'owner'])) {
      return response()->json([
        'success' => false,
        'message' => 'Akses ditolak. Hanya role cashier dan owner yang diizinkan.',
      ], 403);
    }

    // Validasi format dasar request body
    $validator = Validator::make($request->all(), [
      'items' => 'required|array|min:1',
      'items.*.product_id' => 'required|string',
      'items.*.qty' => 'required|integer',
      'payment_method' => 'required|in:tunai,qris,transfer',
      'offline_id' => 'nullable|string|max:100',
      'transaction_time' => 'nullable|date',
    ], [
      'items.required' => 'items wajib diisi',
      'items.array' => 'items harus berupa array',
      'items.min' => 'items minimal berisi 1 produk',
      'items.*.product_id.required' => 'product_id wajib diisi',
      'items.*.qty.required' => 'qty wajib diisi',
      'items.*.qty.integer' => 'qty harus berupa angka bulat',
      'payment_method.required' => 'payment_method wajib diisi',
      'payment_method.in' => 'payment_method harus salah satu dari tunai, qris, transfer',
      'offline_id.string' => 'offline_id harus berupa teks',
      'transaction_time.date' => 'transaction_time harus berupa tanggal yang valid',
    ]);

    if ($validator->fails()) {
      $errors = [];
      foreach ($validator->errors()->messages() as $field => $messages) {
        foreach ($messages as $msg) {
          $errors[] = [
            'field' => $field,
            'message' => $msg,
          ];
        }
      }

      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors' => $errors,
      ], 422);
    }

    // Validasi transaction_time tidak boleh di masa depan secara tidak wajar (> 5 menit)
    $txTimeInput = $request->input('transaction_time');
    $timezone = (string) config('app.timezone', 'Asia/Makassar');
    $txTime = $txTimeInput
      ? Carbon::parse($txTimeInput)->setTimezone($timezone)
      : Carbon::now($timezone);
    if ($txTime->greaterThan(Carbon::now($timezone)->addMinutes(5))) {
      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors' => [
          [
            'field' => 'transaction_time',
            'message' => 'transaction_time tidak boleh berada di masa depan',
          ],
        ],
      ], 422);
    }

    // Idempotency check: jika offline_id sudah ada, kembalikan order yang sudah ada
    $offlineId = $request->input('offline_id');
    if (!empty($offlineId)) {
      $existingOrder = Order::where('offline_id', $offlineId)->first();
      if ($existingOrder) {
        return response()->json([
          'message' => 'Transaksi sudah tersinkronisasi sebelumnya',
          'data' => $this->formatOrderResponse($existingOrder),
        ], 200);
      }
    }

    $itemsInput = $request->input('items');
    $processedItems = [];
    $totalAmount = 0;
    $businessErrors = [];

    foreach ($itemsInput as $index => $item) {
      // Validasi qty > 0 sesuai contoh response 400 di Swagger
      if ($item['qty'] <= 0) {
        $businessErrors[] = [
          'field' => "items[{$index}].qty",
          'message' => 'qty harus lebih besar dari 0',
        ];
        continue;
      }

      // Ambil data produk dari database (mencegah manipulasi harga)
      $product = Product::find($item['product_id']);

      if (!$product) {
        return response()->json([
          'success' => false,
          'message' => "Produk dengan id {$item['product_id']} tidak ditemukan",
        ], 404);
      }

      // Cek apakah produk aktif (sesuaikan nama field status aktif di model Product Anda)
      if (isset($product->is_active) && !$product->is_active) {
        $businessErrors[] = [
          'field' => "items[{$index}].product_id",
          'message' => "Produk {$product->name} tidak aktif",
        ];
        continue;
      }

      // Sesuaikan nama field harga jual & modal dengan skema collection products Anda
      $priceAtSale = (float) ($product->selling_price ?? $product->price ?? 0);
      $costAtSale = (float) ($product->cost_price ?? $product->cost ?? 0);
      $qty = (int) $item['qty'];

      $processedItems[] = [
        'product_id' => (string) $product->_id,
        'product_name' => $product->name,
        'category' => $product->category,
        'qty' => $qty,
        'price_at_sale' => $priceAtSale,
        'cost_at_sale' => $costAtSale,
      ];

      $totalAmount += ($priceAtSale * $qty);
    }

    if (!empty($businessErrors)) {
      return response()->json([
        'success' => false,
        'message' => 'Produk tidak aktif atau kuantitas tidak valid',
        'errors' => $businessErrors,
      ], 400);
    }

    // Generate transaction_id format: TRX-YYYYMMDD-XXXXXX (suffix acak unik)
    $datePrefix = $this->transactionDatePrefix($txTime);
    do {
      $suffix = strtoupper(substr(bin2hex(random_bytes(4)), 0, 6));
      $transactionId = "TRX-{$datePrefix}-{$suffix}";
    } while (Order::where('transaction_id', $transactionId)->exists());

    // Simpan transaksi ke MongoDB
    $orderData = [
      'transaction_id' => $transactionId,
      'source' => 'pos',
      'cashier_id' => (string) $user->_id,
      'items' => $processedItems,
      'total' => $totalAmount,
      'payment_method' => $request->input('payment_method'),
      'transaction_time' => $txTime,
    ];
    if (!empty($offlineId)) {
      $orderData['offline_id'] = $offlineId;
    }

    try {
      $order = Order::create($orderData);
    } catch (Throwable $exception) {
      if (!empty($offlineId) && $this->isDuplicateKeyException($exception)) {
        $existingOrder = Order::where('offline_id', $offlineId)->first();
        if ($existingOrder) {
          return response()->json([
            'message' => 'Transaksi sudah tersinkronisasi sebelumnya',
            'data' => $this->formatOrderResponse($existingOrder),
          ], 200);
        }
      }

      throw $exception;
    }

    return response()->json([
      'message' => 'Transaksi berhasil dibuat',
      'data' => $this->formatOrderResponse($order),
    ], 201);
  }

  /**
   * GET /api/v1/pos/orders/today
   * Mengambil seluruh transaksi POS pada hari ini
   */
  public function today()
  {
    $user = auth()->user();

    if (!$user || !in_array($user->role, ['cashier', 'owner'])) {
      return response()->json([
        'success' => false,
        'message' => 'Akses ditolak. Hanya role cashier dan owner yang diizinkan.',
      ], 403);
    }

    $startOfDay = Carbon::today()->startOfDay();
    $endOfDay = Carbon::today()->endOfDay();

    $orders = Order::where('source', 'pos')
      ->whereBetween('transaction_time', [$startOfDay, $endOfDay])
      ->orderBy('transaction_time', 'asc')
      ->get();

    $totalOmzet = $orders->sum('total');

    $formattedOrders = $orders->map(function ($order) {
      return $this->formatOrderResponse($order);
    })->values();

    return response()->json([
      'date' => Carbon::today()->format('Y-m-d'),
      'total_transactions' => $orders->count(),
      'total_omzet' => $totalOmzet,
      'data' => $formattedOrders,
    ], 200);
  }

  /**
   * Helper untuk memastikan format output JSON sesuai dengan skema Swagger
   */
  private function formatOrderResponse(Order $order): array
  {
    return [
      '_id' => (string) $order->_id,
      'transaction_id' => $order->transaction_id,
      'source' => $order->source ?? 'pos',
      'cashier_id' => $order->cashier_id,
      'items' => $order->items,
      'total' => $order->total,
      'payment_method' => $order->payment_method,
      'transaction_time' => $order->transaction_time ? $order->transaction_time->toISOString() : null,
      'createdAt' => $order->createdAt ? $order->createdAt->toISOString() : null,
    ];
  }

  private function isDuplicateKeyException(Throwable $exception): bool
  {
    if ((int) $exception->getCode() === 11000
      || preg_match('/(?:E)?11000|duplicate\s+key/i', $exception->getMessage())) {
      return true;
    }

    $previous = $exception->getPrevious();
    return $previous instanceof Throwable
      ? $this->isDuplicateKeyException($previous)
      : false;
  }

  private function transactionDatePrefix(Carbon $transactionTime): string
  {
    $timezone = (string) config('app.timezone', 'Asia/Makassar');

    return $transactionTime->copy()->setTimezone($timezone)->format('Ymd');
  }
}
