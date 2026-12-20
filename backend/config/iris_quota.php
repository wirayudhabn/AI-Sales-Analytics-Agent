<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Zona Waktu & Identitas Model
    |--------------------------------------------------------------------------
    */
    'timezone' => env('IRIS_CAFE_TIMEZONE', 'Asia/Makassar'),
    'model' => env('DEEPSEEK_MODEL', 'deepseek-chat'),

    /*
    |--------------------------------------------------------------------------
    | Batas Kuota & Anti-Spam per Akun Cafe
    |--------------------------------------------------------------------------
    */
    'limits' => [
        // Batas mutlak biaya bulanan dalam Rupiah
        'monthly_cost_idr' => (float) env('IRIS_MONTHLY_COST_LIMIT_IDR', 30000),

        // Batas token harian (reset 00:00 waktu lokal cafe, tidak diakumulasi)
        'daily_tokens' => (int) env('IRIS_DAILY_TOKEN_LIMIT', 100000),

        // Batas token per jendela 5 jam (dimulai dari pesan pertama)
        'window_tokens' => (int) env('IRIS_WINDOW_TOKEN_LIMIT', 40000),
        'window_hours' => (int) env('IRIS_WINDOW_HOURS', 5),

        // Anti-spam & batas per panggilan
        'max_messages_per_minute' => (int) env('IRIS_MAX_MESSAGES_PER_MINUTE', 5),
        'max_active_requests' => (int) env('IRIS_MAX_ACTIVE_REQUESTS', 1),
        'active_request_ttl_seconds' => (int) env('IRIS_ACTIVE_REQUEST_TTL_SECONDS', 120),
        'max_input_chars' => (int) env('IRIS_MAX_INPUT_CHARS', 2000),
        'max_output_tokens' => (int) env('IRIS_MAX_OUTPUT_TOKENS', 1500),

        // Hemat token: jumlah pesan riwayat maksimal yang dikirim ke model
        'max_history_messages' => (int) env('IRIS_MAX_HISTORY_MESSAGES', 6),
    ],

    /*
    |--------------------------------------------------------------------------
    | Tarif Token (USD per 1 juta token) & Kurs
    |--------------------------------------------------------------------------
    */
    'pricing' => [
        'usd_per_million_input_miss' => (float) env('IRIS_PRICE_INPUT_MISS_USD', 0.30),
        'usd_per_million_input_hit' => (float) env('IRIS_PRICE_INPUT_HIT_USD', 0.006),
        'usd_per_million_output' => (float) env('IRIS_PRICE_OUTPUT_USD', 1.20),
        'usd_to_idr' => (float) env('IRIS_USD_TO_IDR', 18500),
    ],
];
