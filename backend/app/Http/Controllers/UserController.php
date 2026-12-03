<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class UserController extends Controller
{
  /**
   * Mengambil daftar pengguna dengan role cashier.
   * GET /api/v1/users/cashiers
   */
  public function getCashiers(Request $request): JsonResponse
  {
    // 1. Cek otorisasi role (Hanya owner yang diizinkan)
    $currentUser = auth('api')->user() ?? $request->user();

    if (!$currentUser || $currentUser->role !== 'owner') {
      return response()->json([
        'success' => false,
        'message' => 'Forbidden, endpoint ini hanya dapat diakses oleh owner',
      ], 403);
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
    $formattedData = $cashiers->map(function ($user) {
      return [
        '_id'       => (string) ($user->_id ?? $user->id),
        'name'      => $user->name,
        'email'     => $user->email,
        'role'      => $user->role,
        'is_active' => (bool) $user->is_active,
        'createdAt' => $user->createdAt ? $user->createdAt->toISOString() : null,
        'updatedAt' => $user->updatedAt ? $user->updatedAt->toISOString() : null,
      ];
    });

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
}
