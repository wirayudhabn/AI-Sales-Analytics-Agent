<?php

use App\Http\Controllers\AuthController;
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

        // Endpoint khusus Owner (pengecekan role ada di controller / middleware)
        Route::get('/users/cashiers', [UserController::class, 'getCashiers']);
    });
});
