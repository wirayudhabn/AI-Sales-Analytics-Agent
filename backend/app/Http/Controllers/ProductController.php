<?php

namespace App\Http\Controllers;

use App\Models\Product;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class ProductController extends Controller
{
  /**
   * GET /api/v1/products
   * Dapat diakses oleh owner dan cashier.
   */
  public function index(Request $request)
  {
    $validator = Validator::make($request->all(), [
      'page'     => 'sometimes|integer|min:1',
      'limit'    => 'sometimes|integer|min:1|max:100',
      'search'   => 'sometimes|string',
      'category' => 'sometimes|in:Kopi,Minuman,Makanan,Snack,Dessert',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    $page  = (int) $request->query('page', 1);
    $limit = (int) $request->query('limit', 10);

    $query = Product::with('user');

    if ($request->filled('search')) {
      $search = preg_quote($request->query('search'), '/');
      $query->where(function ($q) use ($search) {
        $q->where('name', 'regexp', "/{$search}/i")
          ->orWhere('product_code', 'regexp', "/{$search}/i");
      });
    }

    if ($request->filled('category')) {
      $query->where('category', $request->query('category'));
    }

    $paginator = $query->orderBy('product_code', 'asc')
      ->paginate($limit, ['*'], 'page', $page);

    $products = collect($paginator->items())->map(function ($product) {
      return $this->formatProduct($product, true);
    });

    return response()->json([
      'data'       => $products,
      'pagination' => [
        'page'        => $paginator->currentPage(),
        'limit'       => $paginator->perPage(),
        'total_items' => $paginator->total(),
        'total_pages' => $paginator->lastPage(),
      ],
    ], 200);
  }

  /**
   * POST /api/v1/products
   * Khusus role owner.
   */
  public function store(Request $request)
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    $data = $this->normalizeBooleanInput($request->all());

    $validator = Validator::make($data, [
      'user_id'       => ['nullable', 'string', 'regex:/^[a-fA-F0-9]{24}$/'],
      'name'          => 'required|string|min:1',
      'image'         => 'nullable|image|mimes:jpg,jpeg,png,webp|max:2048',
      'category'      => 'required|in:Kopi,Minuman,Makanan,Snack,Dessert',
      'selling_price' => 'required|numeric|min:0',
      'cost_price'    => 'nullable|numeric|min:0',
      'is_active'     => 'sometimes|boolean',
    ], [
      'selling_price.min' => 'selling_price harus berupa angka positif',
      'category.in'       => 'category harus salah satu dari Kopi, Minuman, Makanan, Snack, Dessert',
    ]);

    // Validasi tambahan: pastikan user_id ada di koleksi users jika dikirim
    $validator->after(function ($validator) use ($data) {
      if (!empty($data['user_id']) && !User::find($data['user_id'])) {
        $validator->errors()->add('user_id', 'Kasir dengan user_id tersebut tidak ditemukan');
      }
    });

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    // Proses upload gambar ke public/images/products
    $imagePath = null;
    if ($request->hasFile('image')) {
      $imagePath = $this->uploadImage($request->file('image'), $data['name']);
    }

    // Default user_id ke user yang sedang login jika tidak diisi di request
    $authUser  = $request->user() ?? auth()->user();
    $cashierId = $data['user_id'] ?? ($authUser ? (string) $authUser->_id : null);

    $product = Product::create([
      'user_id'       => $cashierId,
      'product_code'  => $this->generateProductCode(),
      'name'          => $data['name'],
      'image'         => $imagePath,
      'category'      => $data['category'],
      'selling_price' => (float) $data['selling_price'],
      'cost_price'    => isset($data['cost_price']) && $data['cost_price'] !== ''
        ? (float) $data['cost_price']
        : null,
      'is_active'     => array_key_exists('is_active', $data) ? (bool) $data['is_active'] : true,
    ]);

    return response()->json([
      'message' => 'Produk berhasil dibuat',
      'data'    => $this->formatProduct($product, false),
    ], 201);
  }

  /**
   * PUT /api/v1/products/{id} (atau POST dengan _method=PUT)
   * Khusus role owner.
   */
  public function update(Request $request, string $id)
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    if (!preg_match('/^[a-fA-F0-9]{24}$/', $id) || !($product = Product::find($id))) {
      return response()->json([
        'success' => false,
        'message' => "Produk dengan id {$id} tidak ditemukan",
      ], 404);
    }

    $data = $this->normalizeBooleanInput($request->except(['_method']));

    // Cek minimal 1 field dikirim
    $allowedFields = ['user_id', 'name', 'category', 'selling_price', 'cost_price', 'is_active'];
    $hasInput = collect($allowedFields)->contains(fn($f) => array_key_exists($f, $data))
      || $request->hasFile('image');

    if (!$hasInput) {
      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors'  => [
          [
            'field'   => 'body',
            'message' => 'Minimal satu field harus dikirim untuk memperbarui produk',
          ],
        ],
      ], 422);
    }

    $validator = Validator::make($data, [
      'user_id'       => ['sometimes', 'nullable', 'string', 'regex:/^[a-fA-F0-9]{24}$/'],
      'name'          => 'sometimes|string|min:1',
      'image'         => 'sometimes|nullable|image|mimes:jpg,jpeg,png,webp|max:2048',
      'category'      => 'sometimes|in:Kopi,Minuman,Makanan,Snack,Dessert',
      'selling_price' => 'sometimes|numeric|min:0',
      'cost_price'    => 'sometimes|nullable|numeric|min:0',
      'is_active'     => 'sometimes|boolean',
    ], [
      'selling_price.min' => 'selling_price harus berupa angka positif',
      'category.in'       => 'category harus salah satu dari Kopi, Minuman, Makanan, Snack, Dessert',
    ]);

    $validator->after(function ($validator) use ($data) {
      if (!empty($data['user_id']) && !User::find($data['user_id'])) {
        $validator->errors()->add('user_id', 'Kasir dengan user_id tersebut tidak ditemukan');
      }
    });

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator);
    }

    if (array_key_exists('user_id', $data)) {
      $product->user_id = $data['user_id'] ?: null;
    }
    if (array_key_exists('name', $data)) {
      $product->name = $data['name'];
    }
    if (array_key_exists('category', $data)) {
      $product->category = $data['category'];
    }
    if (array_key_exists('selling_price', $data)) {
      $product->selling_price = (float) $data['selling_price'];
    }
    if (array_key_exists('cost_price', $data)) {
      $product->cost_price = ($data['cost_price'] !== null && $data['cost_price'] !== '')
        ? (float) $data['cost_price']
        : null;
    }
    if (array_key_exists('is_active', $data)) {
      $product->is_active = (bool) $data['is_active'];
    }

    // Ganti gambar jika ada file baru yang diupload
    if ($request->hasFile('image')) {
      $this->deleteOldImage($product->image);
      $product->image = $this->uploadImage($request->file('image'), $product->name);
    }

    $product->save();

    return response()->json([
      'message' => 'Produk berhasil diperbarui',
      'data'    => $this->formatProduct($product, false),
    ], 200);
  }

  /**
   * DELETE /api/v1/products/{id}
   * Soft delete (is_active = false), khusus role owner.
   */
  public function destroy(Request $request, string $id)
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    if (!preg_match('/^[a-fA-F0-9]{24}$/', $id) || !($product = Product::find($id))) {
      return response()->json([
        'success' => false,
        'message' => "Produk dengan id {$id} tidak ditemukan",
      ], 404);
    }

    $product->is_active = false;
    $product->save();

    return response()->json([
      'message' => 'Produk berhasil dinonaktifkan',
      'data'    => $this->formatProduct($product, false),
    ], 200);
  }

  /**
   * Memastikan user yang mengakses memiliki role 'owner'.
   */
  private function ensureOwner(Request $request)
  {
    $user = $request->user() ?? auth()->user();

    if (!$user || $user->role !== 'owner') {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner',
      ], 403);
    }

    return null;
  }

  /**
   * Generate kode produk otomatis dengan format KPI-XXX.
   */
  private function generateProductCode(): string
  {
    $latest = Product::where('product_code', 'regexp', '/^KPI-\d+$/')
      ->orderBy('product_code', 'desc')
      ->first();

    $nextNumber = 1;
    if ($latest && preg_match('/^KPI-(\d+)$/', $latest->product_code, $matches)) {
      $nextNumber = ((int) $matches[1]) + 1;
    }

    return 'KPI-' . str_pad((string) $nextNumber, 3, '0', STR_PAD_LEFT);
  }

  /**
   * Simpan gambar ke public/images/products dan kembalikan path relatifnya.
   */
  private function uploadImage($file, string $productName): string
  {
    $directory = public_path('images/products');
    if (!File::exists($directory)) {
      File::makeDirectory($directory, 0755, true);
    }

    $slug      = Str::slug($productName);
    $extension = $file->getClientOriginalExtension();
    $filename  = time() . '_' . $slug . '.' . $extension;

    $file->move($directory, $filename);

    return 'images/products/' . $filename;
  }

  /**
   * Hapus file gambar lama di folder public jika ada.
   */
  private function deleteOldImage(?string $relativePath): void
  {
    if (!$relativePath) {
      return;
    }

    $fullPath = public_path($relativePath);
    if (File::exists($fullPath)) {
      File::delete($fullPath);
    }
  }

  /**
   * Konversi string "true"/"false" dari multipart/form-data menjadi boolean PHP.
   */
  private function normalizeBooleanInput(array $data): array
  {
    if (array_key_exists('is_active', $data) && is_string($data['is_active'])) {
      $lower = strtolower($data['is_active']);
      if (in_array($lower, ['true', '1'], true)) {
        $data['is_active'] = true;
      } elseif (in_array($lower, ['false', '0'], true)) {
        $data['is_active'] = false;
      }
    }

    return $data;
  }

  /**
   * Format response JSON sesuai schema Product di OpenAPI.
   */
  private function formatProduct(Product $product, bool $includeUser = false): array
  {
    $formatted = [
      '_id'           => (string) $product->_id,
      'user_id'       => $product->user_id ? (string) $product->user_id : null,
      'product_code'  => $product->product_code,
      'name'          => $product->name,
      'image'         => $product->image,
      'image_url'     => $product->image_url,
      'category'      => $product->category,
      'selling_price' => (float) $product->selling_price,
      'cost_price'    => $product->cost_price !== null ? (float) $product->cost_price : null,
      'is_active'     => (bool) $product->is_active,
    ];

    if ($includeUser) {
      $formatted['user'] = $product->user ? [
        '_id'   => (string) $product->user->_id,
        'name'  => $product->user->name,
        'email' => $product->user->email,
        'role'  => $product->user->role,
      ] : null;
    }

    $formatted['createdAt'] = $product->createdAt?->utc()->format('Y-m-d\TH:i:s.v\Z');
    $formatted['updatedAt'] = $product->updatedAt?->utc()->format('Y-m-d\TH:i:s.v\Z');

    return $formatted;
  }

  /**
   * Format response error validasi 422 sesuai schema ErrorResponse di OpenAPI.
   */
  private function validationErrorResponse($validator)
  {
    $errors = collect($validator->errors()->messages())->map(function ($messages, $field) {
      return [
        'field'   => $field,
        'message' => $messages[0],
      ];
    })->values();

    return response()->json([
      'success' => false,
      'message' => 'Validasi gagal',
      'errors'  => $errors,
    ], 422);
  }
}
