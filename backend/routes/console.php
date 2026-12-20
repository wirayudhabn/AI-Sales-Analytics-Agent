<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('report:send-daily-sales')
    ->dailyAt('20:00')
    ->timezone(config('app.timezone'))
    ->withoutOverlapping()
    ->onFailure(function () {
        Log::error('Scheduled command report:send-daily-sales gagal dijalankan.');
    });
