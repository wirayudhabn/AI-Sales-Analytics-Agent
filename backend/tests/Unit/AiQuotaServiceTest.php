<?php

namespace Tests\Unit;

use App\Exceptions\QuotaExceededException;
use App\Services\AiQuotaService;
use Carbon\Carbon;
use Tests\TestCase;

class AiQuotaServiceTest extends TestCase
{
    private function makeQuotaService(?Carbon $now = null): AiQuotaService
    {
        config([
            'iris_quota.limits.monthly_cost_idr' => 30000,
            'iris_quota.limits.daily_tokens' => 100000,
            'iris_quota.limits.window_tokens' => 40000,
            'iris_quota.limits.window_hours' => 5,
            'iris_quota.limits.max_messages_per_minute' => 5,
            'iris_quota.limits.max_active_requests' => 1,
            'iris_quota.limits.active_request_ttl_seconds' => 120,
            'iris_quota.limits.max_input_chars' => 2000,
            'iris_quota.limits.max_output_tokens' => 1500,
        ]);

        $service = new AiQuotaService();
        $service->useInMemoryStore(true);
        if ($now !== null) {
            $service->setTestNow($now);
        }

        return $service;
    }

    public function test_it_calculates_cost_from_usage_fields_accurately(): void
    {
        $service = $this->makeQuotaService();

        $usage = $service->extractUsageTokens([
            'prompt_cache_hit_tokens' => 1000,
            'prompt_cache_miss_tokens' => 500,
            'completion_tokens' => 250,
        ]);

        $this->assertSame(1000, $usage['input_cache_hit']);
        $this->assertSame(500, $usage['input_cache_miss']);
        $this->assertSame(250, $usage['output']);
        $this->assertSame(1750, $usage['total_tokens']);

        // (500*0.30 + 1000*0.006 + 250*1.20) / 1_000_000 * 18500
        // = (150 + 6 + 300) / 1_000_000 * 18500 = 456 * 0.0185 = 8.436 Rp
        $costIdr = $service->calculateCostIdr(500, 1000, 250);
        $this->assertEqualsWithDelta(8.436, $costIdr, 0.001);
    }

    public function test_it_rejects_input_exceeding_2000_characters(): void
    {
        $service = $this->makeQuotaService();
        $service->validateInputLength(str_repeat('a', 2000));

        $this->expectException(QuotaExceededException::class);
        $this->expectExceptionMessage('maksimal 2000 karakter');
        $service->validateInputLength(str_repeat('a', 2001));
    }

    public function test_it_blocks_concurrent_active_requests_and_releases_on_settle(): void
    {
        $now = Carbon::create(2026, 12, 16, 10, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        $res1 = $service->reserveForRequest('owner-1', 300);

        try {
            $service->reserveForRequest('owner-1', 300);
            $this->fail('Expected concurrent request to be rejected with 429.');
        } catch (QuotaExceededException $e) {
            $this->assertSame(429, $e->getCode());
            $this->assertSame('active_request', $e->limitType);
        }

        // Setelah settle (mis. selesai, error, atau stream batal), request baru diizinkan lagi
        $service->settleReservation('owner-1', $res1, [
            'input_cache_hit' => 200,
            'input_cache_miss' => 100,
            'output' => 150,
            'total_tokens' => 450,
        ]);

        $res2 = $service->reserveForRequest('owner-1', 300);
        $this->assertArrayHasKey('reservation_id', $res2);
    }

    public function test_it_enforces_5_messages_per_minute_anti_spam_and_recovers(): void
    {
        $now = Carbon::create(2026, 12, 16, 10, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        for ($i = 0; $i < 5; $i++) {
            $service->setTestNow($now->copy()->addSeconds($i * 5));
            $res = $service->reserveForRequest('owner-spam', 200);
            $service->settleReservation('owner-spam', $res, [
                'input_cache_hit' => 100,
                'input_cache_miss' => 100,
                'output' => 100,
                'total_tokens' => 300,
            ]);
        }

        // Pesan ke-6 dalam 1 menit harus ditolak HTTP 429
        $service->setTestNow($now->copy()->addSeconds(30));
        try {
            $service->reserveForRequest('owner-spam', 200);
            $this->fail('Expected 6th message in 1 minute to be rejected.');
        } catch (QuotaExceededException $e) {
            $this->assertSame('rate_limit_minute', $e->limitType);
            $this->assertNotNull($e->resetAt);
            $this->assertGreaterThan(0, $e->retryAfterSeconds);
        }

        // Setelah 61 detik dari pesan pertama, slot menit terbuka kembali
        $service->setTestNow($now->copy()->addSeconds(61));
        $res6 = $service->reserveForRequest('owner-spam', 200);
        $this->assertArrayHasKey('reservation_id', $res6);
    }

    public function test_it_enforces_5_hour_window_limit_and_resets_after_5_hours(): void
    {
        $now = Carbon::create(2026, 12, 16, 8, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        // Konsumsi 39.000 token dalam jendela 5 jam (dibagi antar menit agar tidak kena anti-spam)
        for ($i = 0; $i < 3; $i++) {
            $service->setTestNow($now->copy()->addMinutes($i * 2));
            $res = $service->reserveForRequest('owner-win', 500);
            $service->settleReservation('owner-win', $res, [
                'input_cache_hit' => 5000,
                'input_cache_miss' => 6500,
                'output' => 1500,
                'total_tokens' => 13000,
            ]);
        }

        $status = $service->getQuotaStatus('owner-win');
        $this->assertSame(39000, $status['window']['used_tokens']);
        $this->assertTrue($status['warning_80']);

        // Estimasi 500 input + 1500 output = 2000 -> total 41.000 > 40.000 -> ditolak
        $service->setTestNow($now->copy()->addMinutes(10));
        try {
            $service->reserveForRequest('owner-win', 500);
            $this->fail('Expected 5-hour window limit to reject request.');
        } catch (QuotaExceededException $e) {
            $this->assertSame('window_tokens', $e->limitType);
            $this->assertNotNull($e->resetAt);
        }

        // Maju 5 jam + 1 detik dari pesan pertama -> jendela 5 jam reset ke 0
        $service->setTestNow($now->copy()->addHours(5)->addSecond());
        $afterReset = $service->getQuotaStatus('owner-win');
        $this->assertSame(0, $afterReset['window']['used_tokens']);
        $this->assertSame(39000, $afterReset['daily']['used_tokens']);

        $resAfter = $service->reserveForRequest('owner-win', 500);
        $this->assertArrayHasKey('reservation_id', $resAfter);
    }

    public function test_it_enforces_daily_limit_and_resets_at_local_midnight_without_carryover(): void
    {
        $now = Carbon::create(2026, 12, 16, 10, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        // Habiskan 99.000 token di dua jendela berbeda dalam hari yang sama
        for ($w = 0; $w < 3; $w++) {
            $base = $now->copy()->addHours($w * 5 + ($w > 0 ? 1 : 0));
            for ($i = 0; $i < 3; $i++) {
                $service->setTestNow($base->copy()->addMinutes($i * 2));
                $res = $service->reserveForRequest('owner-daily', 400);
                $service->settleReservation('owner-daily', $res, [
                    'input_cache_hit' => 5000,
                    'input_cache_miss' => 4500,
                    'output' => 1500,
                    'total_tokens' => 11000,
                ]);
            }
        }

        $status = $service->getQuotaStatus('owner-daily');
        $this->assertSame(99000, $status['daily']['used_tokens']);

        // Permintaan berikutnya (estimasi 400 + 1500 = 1900) melewati 100.000 -> ditolak
        $service->setTestNow($now->copy()->addHours(12));
        try {
            $service->reserveForRequest('owner-daily', 400);
            $this->fail('Expected daily token limit to reject request.');
        } catch (QuotaExceededException $e) {
            $this->assertSame('daily_tokens', $e->limitType);
        }

        // Pindah ke hari berikutnya pukul 00:00:01 waktu lokal cafe -> reset harian ke 0 (tanpa akumulasi)
        $midnight = Carbon::create(2026, 12, 17, 0, 0, 1, 'Asia/Makassar');
        $service->setTestNow($midnight);
        $resetStatus = $service->getQuotaStatus('owner-daily');
        $this->assertSame(0, $resetStatus['daily']['used_tokens']);
        $this->assertSame(100000, $resetStatus['daily']['limit_tokens']);
    }

    public function test_it_enforces_absolute_monthly_cost_limit_and_resets_next_month(): void
    {
        $now = Carbon::create(2026, 12, 16, 10, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        // Gunakan batas bulanan kecil via config sementara untuk menguji batas mutlak Rp30.000
        // 1.350.000 output tokens * 1.20 / 1_000_000 * 18500 = Rp29.970
        $res = $service->reserveForRequest('owner-month', 100);
        $service->settleReservation('owner-month', $res, [
            'input_cache_hit' => 0,
            'input_cache_miss' => 0,
            'output' => 1350000,
            'total_tokens' => 1350000,
        ]);

        // Reset jendela & hari agar hanya batas bulanan yang memblokir
        $nextDay = Carbon::create(2026, 12, 17, 10, 0, 0, 'Asia/Makassar');
        $service->setTestNow($nextDay);

        // Reservasi 100 input + 1500 output = Rp33,855 -> total Rp30.003,855 > Rp30.000 -> ditolak!
        try {
            $service->reserveForRequest('owner-month', 100);
            $this->fail('Expected monthly Rp30.000 limit to reject request.');
        } catch (QuotaExceededException $e) {
            $this->assertSame('monthly_cost', $e->limitType);
            $this->assertNotNull($e->resetAt);
        }

        // Bulan baru (1 Jan 2027) -> biaya bulanan reset ke Rp0
        $service->setTestNow(Carbon::create(2027, 1, 1, 0, 0, 1, 'Asia/Makassar'));
        $janStatus = $service->getQuotaStatus('owner-month');
        $this->assertEquals(0.0, $janStatus['monthly']['used_cost_idr']);
        $resJan = $service->reserveForRequest('owner-month', 100);
        $this->assertArrayHasKey('reservation_id', $resJan);
    }

    public function test_it_releases_reservation_accurately_when_stream_cancelled_or_failed(): void
    {
        $now = Carbon::create(2026, 12, 16, 11, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        $res = $service->reserveForRequest('owner-cancel', 500);
        $during = $service->getQuotaStatus('owner-cancel');
        // Saat reservasi aktif: 500 + 1500 = 2000 token tereservasi
        $this->assertSame(2000, $during['window']['used_tokens']);
        $this->assertSame(1, $during['active_requests']);

        // Stream dibatalkan setelah menerima 120 output token parsial
        $afterCancel = $service->settleReservation('owner-cancel', $res, [
            'input_cache_hit' => 0,
            'input_cache_miss' => 0,
            'output' => 120,
            'total_tokens' => 120,
        ]);

        $this->assertSame(120, $afterCancel['window']['used_tokens']);
        $this->assertSame(120, $afterCancel['daily']['used_tokens']);
        $this->assertSame(0, $afterCancel['active_requests']);

        // Request baru bisa langsung berjalan karena active_requests sudah 0
        $res2 = $service->reserveForRequest('owner-cancel', 200);
        $this->assertArrayHasKey('reservation_id', $res2);
    }

    public function test_average_tokens_and_cost_across_typical_cafe_queries(): void
    {
        $now = Carbon::create(2026, 12, 16, 12, 0, 0, 'Asia/Makassar');
        $service = $this->makeQuotaService($now);

        // Simulasi 5 pertanyaan khas pemilik cafe:
        // 1. Chip "Penjualan hari ini" (fast-path DB, 0 token)
        // 2. Pertanyaan umum (cache miss awal)
        // 3. Laporan penjualan mingguan (tool call + ringkasan + judul, kena cache hit system prompt)
        // 4. Pertanyaan lanjutan "Jam tersibuk" (6 pesan terakhir, kena cache hit)
        // 5. Pertanyaan lanjutan "Produk kurang laku" (6 pesan terakhir, kena cache hit)
        $samples = [
            ['hit' => 0, 'miss' => 0, 'out' => 0],         // fast-path: 0 token
            ['hit' => 0, 'miss' => 420, 'out' => 140],     // 560 token
            ['hit' => 900, 'miss' => 520, 'out' => 260],   // 1.680 token (pass 1 + pass 2 + judul)
            ['hit' => 750, 'miss' => 210, 'out' => 180],   // 1.140 token
            ['hit' => 820, 'miss' => 190, 'out' => 170],   // 1.180 token
        ];

        foreach ($samples as $idx => $s) {
            $service->setTestNow($now->copy()->addMinutes($idx * 2));
            if ($s['hit'] + $s['miss'] + $s['out'] === 0) {
                continue;
            }
            $res = $service->reserveForRequest('owner-avg', 300);
            $service->settleReservation('owner-avg', $res, [
                'input_cache_hit' => $s['hit'],
                'input_cache_miss' => $s['miss'],
                'output' => $s['out'],
                'total_tokens' => $s['hit'] + $s['miss'] + $s['out'],
            ]);
        }

        $status = $service->getQuotaStatus('owner-avg');
        $avgTokens = $status['daily']['used_tokens'] / count($samples);
        $avgCostIdr = $status['monthly']['used_cost_idr'] / count($samples);

        $this->assertSame(4560, $status['daily']['used_tokens']);
        $this->assertEqualsWithDelta(912.0, $avgTokens, 0.01);
        $this->assertLessThan(5.0, $avgCostIdr);
    }
}
