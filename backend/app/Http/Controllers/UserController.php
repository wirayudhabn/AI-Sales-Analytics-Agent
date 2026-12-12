<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class UserController extends Controller
{
  /**
   * Memastikan pengguna yang sedang login memiliki role owner.
   */
  private function ensureOwner(Request $request): ?JsonResponse
  {
    $currentUser = auth('api')->user() ?? $request->user();

    if (!$currentUser || $currentUser->role !== 'owner') {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner',
      ], 403);
    }

    return null;
  }

  /**
   * Memformat data kasir sesuai schema Swagger.
   */
  private function formatCashier(User $user): array
  {
    return [
      '_id'       => (string) ($user->_id ?? $user->id),
      'name'      => $user->name,
      'email'     => $user->email,
      'role'      => $user->role,
      'is_active' => (bool) $user->is_active,
      'createdAt' => $user->createdAt ? $user->createdAt->toISOString() : null,
      'updatedAt' => $user->updatedAt ? $user->updatedAt->toISOString() : null,
    ];
  }

  /**
   * Mengambil daftar pengguna dengan role cashier.
   * GET /api/v1/users/cashiers
   */
  public function getCashiers(Request $request): JsonResponse
  {
    // 1. Cek otorisasi role (Hanya owner yang diizinkan)
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    // 2. Ambil & validasi parameter query
    $page = max(1, (int) $request->query('page', 1));
    $limit = max(1, (int) $request->query('limit', 10));
    $search = $request->query('search');
    $isActive = $request->query('is_active');

    // 3. Query dasar khusus role cashier
    $query = User::where('role', 'cashier');

    // Filter pencarian berdasarkan nama atau email (case-insensitive)
    if (!empty($search)) {
      $query->where(function ($q) use ($search) {
        $q->where('name', 'like', '%' . $search . '%')
          ->orWhere('email', 'like', '%' . $search . '%');
      });
    }

    // Filter status aktif (menangani boolean maupun string 'true'/'false' dari URL)
    if ($request->has('is_active') && $isActive !== '' && $isActive !== null) {
      $boolValue = filter_var($isActive, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
      if ($boolValue !== null) {
        $query->where('is_active', $boolValue);
      }
    }

    // 4. Hitung total data & paginasi
    $totalItems = $query->count();
    $totalPages = (int) ceil($totalItems / $limit);

    $cashiers = $query->orderBy('createdAt', 'desc')
      ->skip(($page - 1) * $limit)
      ->take($limit)
      ->get();

    // 5. Format response sesuai schema Swagger
    $formattedData = $cashiers->map(fn (User $user) => $this->formatCashier($user));

    return response()->json([
      'data' => $formattedData,
      'pagination' => [
        'page'        => $page,
        'limit'       => $limit,
        'total_items' => $totalItems,
        'total_pages' => $totalPages,
      ],
    ], 200);
  }

  /**
   * Menambahkan akun kasir baru.
   * POST /api/v1/users/cashiers
   */
  public function createCashier(Request $request): JsonResponse
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    $validator = Validator::make($request->all(), [
      'name'     => 'required|string|max:255',
      'email'    => 'required|string|email|max:255|unique:users,email',
      'password' => 'required|string|min:6',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator->errors()->toArray());
    }

    $cashier = User::create([
      'name'      => $request->input('name'),
      'email'     => $request->input('email'),
      'password'  => $request->input('password'),
      'role'      => 'cashier',
      'is_active' => true,
    ]);

    return response()->json([
      'message' => 'Akun kasir berhasil dibuat',
      'data'    => $this->formatCashier($cashier),
    ], 201);
  }

  /**
   * Memperbarui data akun kasir berdasarkan ID.
   * PUT /api/v1/users/cashiers/{id}
   */
  public function updateCashier(Request $request, string $id): JsonResponse
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    $cashier = User::where('_id', $id)->where('role', 'cashier')->first();

    if (!$cashier) {
      return response()->json([
        'success' => false,
        'message' => "Data dengan id {$id} tidak ditemukan",
      ], 404);
    }

    if (!$request->hasAny(['name', 'email', 'password', 'is_active'])) {
      return response()->json([
        'success' => false,
        'message' => 'Validasi gagal',
        'errors'  => [
          [
            'field'   => 'body',
            'message' => 'Minimal satu field (name, email, password, atau is_active) harus dikirim',
          ],
        ],
      ], 422);
    }

    $validator = Validator::make($request->all(), [
      'name'      => 'sometimes|required|string|max:255',
      'email'     => 'sometimes|required|string|email|max:255|unique:users,email,' . $id . ',_id',
      'password'  => 'sometimes|required|string|min:6',
      'is_active' => 'sometimes|required|boolean',
    ]);

    if ($validator->fails()) {
      return $this->validationErrorResponse($validator->errors()->toArray());
    }

    if ($request->has('name')) {
      $cashier->name = $request->input('name');
    }
    if ($request->has('email')) {
      $cashier->email = $request->input('email');
    }
    if ($request->has('password')) {
      $cashier->password = $request->input('password');
    }
    if ($request->has('is_active')) {
      $cashier->is_active = (bool) $request->input('is_active');
    }

    $cashier->save();

    return response()->json([
      'message' => 'Akun kasir berhasil diperbarui',
      'data'    => $this->formatCashier($cashier),
    ], 200);
  }

  /**
   * Menonaktifkan akun kasir (soft delete: is_active = false).
   * DELETE /api/v1/users/cashiers/{id}
   */
  public function deleteCashier(Request $request, string $id): JsonResponse
  {
    if ($forbidden = $this->ensureOwner($request)) {
      return $forbidden;
    }

    $cashier = User::where('_id', $id)->where('role', 'cashier')->first();

    if (!$cashier) {
      return response()->json([
        'success' => false,
        'message' => "Data dengan id {$id} tidak ditemukan",
      ], 404);
    }

    $cashier->is_active = false;
    $cashier->save();

    return response()->json([
      'message' => 'Akun kasir berhasil dinonaktifkan',
      'data'    => $this->formatCashier($cashier),
    ], 200);
  }

  /**
   * Memformat response error validasi 422 sesuai schema Swagger.
   */
  private function validationErrorResponse(array $errors): JsonResponse
  {
    $formattedErrors = [];
    foreach ($errors as $field => $messages) {
      $formattedErrors[] = [
        'field'   => $field,
        'message' => $messages[0] ?? 'Validasi gagal',
      ];
    }

    return response()->json([
      'success' => false,
      'message' => 'Validasi gagal',
      'errors'  => $formattedErrors,
    ], 422);
  }
}
