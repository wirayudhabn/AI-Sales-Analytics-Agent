<?php

use App\Http\Controllers\AgentController;
use App\Http\Controllers\AnalyticsController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PosOrderController;
use App\Http\Controllers\UserController;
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

        // Products Endpoints
        Route::get('/products', [ProductController::class, 'index']);
        Route::post('/products', [ProductController::class, 'store']);
        Route::match(['put', 'post'], '/products/{id}', [ProductController::class, 'update']);
        Route::delete('/products/{id}', [ProductController::class, 'destroy']);

        // Analytics Endpoints (khusus role owner)
        Route::prefix('analytics')->group(function () {
            Route::get('/summary', [AnalyticsController::class, 'summary']);
            Route::get('/best-selling', [AnalyticsController::class, 'bestSelling']);
            Route::get('/low-margin', [AnalyticsController::class, 'lowMargin']);
            Route::get('/sales-by-category', [AnalyticsController::class, 'salesByCategory']);
            Route::get('/trend', [AnalyticsController::class, 'trend']);
            Route::get('/peak-hours', [AnalyticsController::class, 'peakHours']);
            Route::get('/compare', [AnalyticsController::class, 'compare']);
            Route::get('/anomalies', [AnalyticsController::class, 'anomalies']);
            Route::get('/cashier-closing', [OrderController::class, 'cashierClosing']);
        });

        // AI Agent Endpoints (khusus role owner)
        Route::get('/agent/quota', [AgentController::class, 'quotaStatus']);
        Route::post('/agent/chat', [AgentController::class, 'chat']);
        Route::post('/agent/chat/stream', [AgentController::class, 'chatStream']);
        Route::get('/agent/history', [AgentController::class, 'history']);
        Route::get('/agent/sessions', [AgentController::class, 'sessions']);
        Route::patch('/agent/sessions/{session_id}', [AgentController::class, 'renameSession']);
        Route::delete('/agent/sessions/{session_id}', [AgentController::class, 'deleteSession']);

        // Owner & Validator Orders
        Route::get('/orders', [OrderController::class, 'index']);
        Route::get('/orders/cashier-closing', [OrderController::class, 'cashierClosing']);

        // Validator Orders
        Route::get('/validator/orders', [OrderController::class, 'index']);
        Route::patch('/validator/orders/{id}/validate', [OrderController::class, 'validateDeletion']);

        // POS Orders
        Route::post('/pos/orders', [PosOrderController::class, 'store']);
        Route::get('/pos/orders/today', [PosOrderController::class, 'today']);
        Route::post('/pos/orders/{id}/request-delete', [PosOrderController::class, 'requestDelete']);
        // Endpoint khusus Owner (pengecekan role ada di controller / middleware)
        Route::get('/users/cashiers', [UserController::class, 'getCashiers']);
        Route::post('/users/cashiers', [UserController::class, 'createCashier']);
        Route::put('/users/cashiers/{id}', [UserController::class, 'updateCashier']);
        Route::delete('/users/cashiers/{id}', [UserController::class, 'deleteCashier']);
    });
});
