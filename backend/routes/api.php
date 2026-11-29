<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PosOrderController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/test-api', function (Request $request) {
    return "API success";
});

Route::prefix('v1')->group(function () {
    // Public
    Route::post('/auth/login', [AuthController::class, 'login']);

    // Protected
    Route::middleware('jwt.verify')->group(function () {
        Route::post('/auth/logout', [AuthController::class, 'logout']);

        // Owner Orders
        Route::get('/orders', [OrderController::class, 'index']);

        // POS Orders
        Route::post('/pos/orders', [PosOrderController::class, 'store']);
        Route::get('/pos/orders/today', [PosOrderController::class, 'today']);
    });
});
