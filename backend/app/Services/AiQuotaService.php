<?php

namespace App\Services;

use App\Exceptions\QuotaExceededException;
use App\Models\AiAccountQuota;
use Carbon\Carbon;
use Illuminate\Support\Str;
use MongoDB\Operation\FindOneAndUpdate;

class AiQuotaService
{
    /**
     * @var array<string, array<string, mixed>>|null
     * Digunakan hanya saat mode in-memory diaktifkan untuk unit test tanpa MongoDB server.
     */
    private ?array $memoryStore = null;

    private ?Carbon $testNow = null;

    public function useInMemoryStore(bool $enable = true): self
    {
        $this->memoryStore = $enable ? [] : null;

        return $this;
    }

    public function setTestNow(?Carbon $now): self
    {
        $this->testNow = $now;

        return $this;
    }

    public function now(): Carbon
    {
        $tz = (string) config('iris_quota.timezone', 'Asia/Makassar');

        return $this->testNow
            ? $this->testNow->copy()->setTimezone($tz)
            : Carbon::now($tz);
    }

    /**
     * Ekstrak rincian token dari field `usage` respons DeepSeek API.
     *
     * @param  array<string, mixed>|null  $usage
     * @return array{input_cache_hit: int, input_cache_miss: int, output: int, total_tokens: int}
     */
    public function extractUsageTokens(?array $usage): array
    {
        if (! is_array($usage)) {
            return [
                'input_cache_hit' => 0,
                'input_cache_miss' => 0,
                'output' => 0,
                'total_tokens' => 0,
            ];
        }

        $cacheHit = (int) (
            $usage['prompt_cache_hit_tokens']
            ?? $usage['prompt_tokens_details']['cached_tokens']
            ?? 0
        );
        $promptTokens = (int) ($usage['prompt_tokens'] ?? 0);
        $cacheMiss = isset($usage['prompt_cache_miss_tokens'])
            ? (int) $usage['prompt_cache_miss_tokens']
            : max(0, $promptTokens - $cacheHit);
        $output = (int) ($usage['completion_tokens'] ?? 0);

        $cacheHit = max(0, $cacheHit);
        $cacheMiss = max(0, $cacheMiss);
        $output = max(0, $output);

        return [
            'input_cache_hit' => $cacheHit,
            'input_cache_miss' => $cacheMiss,
            'output' => $output,
            'total_tokens' => $cacheHit + $cacheMiss + $output,
        ];
    }

    /**
     * Hitung biaya dalam Rupiah berdasarkan tarif config (USD per 1 juta token * kurs).
     */
    public function calculateCostIdr(int $inputCacheMiss, int $inputCacheHit, int $output): float
    {
        $priceMiss = (float) config('iris_quota.pricing.usd_per_million_input_miss', 0.30);
        $priceHit = (float) config('iris_quota.pricing.usd_per_million_input_hit', 0.006);
        $priceOutput = (float) config('iris_quota.pricing.usd_per_million_output', 1.20);
        $usdToIdr = (float) config('iris_quota.pricing.usd_to_idr', 18500);

        $usd = ($inputCacheMiss * $priceMiss / 1_000_000)
            + ($inputCacheHit * $priceHit / 1_000_000)
            + ($output * $priceOutput / 1_000_000);

        return round($usd * $usdToIdr, 4);
    }

    /**
     * Validasi panjang karakter input sebelum reservasi kuota.
     */
    public function validateInputLength(string $message): void
    {
        $maxChars = (int) config('iris_quota.limits.max_input_chars', 2000);
        if (mb_strlen($message, 'UTF-8') > $maxChars) {
            throw new QuotaExceededException(
                "Pesan terlalu panjang (maksimal {$maxChars} karakter).",
                'input_length',
                null,
                null
            );
        }
    }

    /**
     * Reservasi kuota secara atomik sebelum memanggil API DeepSeek.
     *
     * @return array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}
     */
    public function reserveForRequest(string $accountId, int $estimatedInputTokens = 400): array
    {
        $now = $this->now();
        $nowTs = $now->getTimestamp();
        $monthKey = $now->format('Y-m');
        $dayKey = $now->format('Y-m-d');

        $limits = $this->getLimits();
        $maxOutputTokens = $limits['max_output_tokens'];
        $reservedTokens = max(1, $estimatedInputTokens + $maxOutputTokens);
        $reservedCostIdr = $this->calculateCostIdr(
            max(0, $estimatedInputTokens),
            0,
            $maxOutputTokens
        );

        $reservationId = 'res-' . Str::lower(Str::random(16));

        if ($this->memoryStore !== null) {
            return $this->reserveInMemory(
                $accountId,
                $reservationId,
                $now,
                $nowTs,
                $monthKey,
                $dayKey,
                $reservedTokens,
                $reservedCostIdr,
                $limits
            );
        }

        return $this->reserveInMongo(
            $accountId,
            $reservationId,
            $now,
            $nowTs,
            $monthKey,
            $dayKey,
            $reservedTokens,
            $reservedCostIdr,
            $limits
        );
    }

    /**
     * Sesuaikan kuota setelah panggilan API selesai, dibatalkan, atau gagal.
     *
     * @param  array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}  $reservation
     * @param  array{input_cache_hit: int, input_cache_miss: int, output: int, total_tokens: int}  $actualUsage
     * @return array<string, mixed>
     */
    public function settleReservation(string $accountId, array $reservation, array $actualUsage): array
    {
        $now = $this->now();
        $monthKey = $now->format('Y-m');
        $dayKey = $now->format('Y-m-d');

        $actualTokens = max(0, (int) ($actualUsage['total_tokens'] ?? 0));
        $actualCostIdr = $this->calculateCostIdr(
            max(0, (int) ($actualUsage['input_cache_miss'] ?? 0)),
            max(0, (int) ($actualUsage['input_cache_hit'] ?? 0)),
            max(0, (int) ($actualUsage['output'] ?? 0))
        );

        if ($this->memoryStore !== null) {
            return $this->settleInMemory(
                $accountId,
                $reservation,
                $monthKey,
                $dayKey,
                $actualTokens,
                $actualCostIdr
            );
        }

        return $this->settleInMongo(
            $accountId,
            $reservation,
            $monthKey,
            $dayKey,
            $actualTokens,
            $actualCostIdr
        );
    }

    /**
     * Ambil ringkasan status kuota terkini untuk UI & API.
     *
     * @return array<string, mixed>
     */
    public function getQuotaStatus(string $accountId): array
    {
        $now = $this->now();
        $nowTs = $now->getTimestamp();
        $monthKey = $now->format('Y-m');
        $dayKey = $now->format('Y-m-d');
        $limits = $this->getLimits();

        if ($this->memoryStore !== null) {
            $doc = $this->ensureMemoryDoc($accountId, $monthKey, $dayKey);
            $doc = $this->normalizeMemoryDocPeriods($accountId, $doc, $nowTs, $monthKey, $dayKey, $limits);
        } else {
            $this->ensureMongoDoc($accountId, $monthKey, $dayKey);
            $this->resetExpiredMongoPeriods($accountId, $nowTs, $monthKey, $dayKey, $limits);
            $doc = $this->fetchMongoDoc($accountId);
        }

        return $this->formatStatusSnapshot($doc, $now, $limits);
    }

    /**
     * @return array{
     *   monthly_cost_idr: float,
     *   daily_tokens: int,
     *   window_tokens: int,
     *   window_hours: int,
     *   max_messages_per_minute: int,
     *   max_active_requests: int,
     *   active_request_ttl_seconds: int,
     *   max_input_chars: int,
     *   max_output_tokens: int
     * }
     */
    public function getLimits(): array
    {
        return [
            'monthly_cost_idr' => (float) config('iris_quota.limits.monthly_cost_idr', 30000),
            'daily_tokens' => (int) config('iris_quota.limits.daily_tokens', 100000),
            'window_tokens' => (int) config('iris_quota.limits.window_tokens', 40000),
            'window_hours' => (int) config('iris_quota.limits.window_hours', 5),
            'max_messages_per_minute' => (int) config('iris_quota.limits.max_messages_per_minute', 5),
            'max_active_requests' => (int) config('iris_quota.limits.max_active_requests', 1),
            'active_request_ttl_seconds' => (int) config('iris_quota.limits.active_request_ttl_seconds', 120),
            'max_input_chars' => (int) config('iris_quota.limits.max_input_chars', 2000),
            'max_output_tokens' => (int) config('iris_quota.limits.max_output_tokens', 1500),
        ];
    }

    /**
     * @param  array<string, mixed>  $limits
     * @return array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}
     */
    private function reserveInMongo(
        string $accountId,
        string $reservationId,
        Carbon $now,
        int $nowTs,
        string $monthKey,
        string $dayKey,
        int $reservedTokens,
        float $reservedCostIdr,
        array $limits
    ): array {
        $this->ensureMongoDoc($accountId, $monthKey, $dayKey);
        $this->resetExpiredMongoPeriods($accountId, $nowTs, $monthKey, $dayKey, $limits);

        $oneMinuteAgo = $nowTs - 60;
        $windowSeconds = $limits['window_hours'] * 3600;
        $windowExpiresAtTs = $nowTs + $windowSeconds;

        // Operasi atomik tunggal: cek seluruh batas & reservasi kuota + kunci active_requests
        $updated = AiAccountQuota::raw(function ($collection) use (
            $accountId,
            $reservationId,
            $nowTs,
            $oneMinuteAgo,
            $windowExpiresAtTs,
            $reservedTokens,
            $reservedCostIdr,
            $limits
        ) {
            return $collection->findOneAndUpdate(
                [
                    'account_id' => $accountId,
                    'active_requests' => ['$lt' => $limits['max_active_requests']],
                    '$expr' => [
                        '$and' => [
                            [
                                '$lt' => [
                                    [
                                        '$size' => [
                                            '$filter' => [
                                                'input' => ['$ifNull' => ['$minute_timestamps', []]],
                                                'as' => 'ts',
                                                'cond' => ['$gte' => ['$$ts', $oneMinuteAgo]],
                                            ],
                                        ],
                                    ],
                                    $limits['max_messages_per_minute'],
                                ],
                            ],
                            [
                                '$lte' => [
                                    ['$add' => ['$daily_tokens', '$daily_reserved_tokens', $reservedTokens]],
                                    $limits['daily_tokens'],
                                ],
                            ],
                            [
                                '$lte' => [
                                    ['$add' => ['$window_tokens', '$window_reserved_tokens', $reservedTokens]],
                                    $limits['window_tokens'],
                                ],
                            ],
                            [
                                '$lte' => [
                                    ['$add' => ['$monthly_cost_idr', '$monthly_reserved_cost_idr', $reservedCostIdr]],
                                    $limits['monthly_cost_idr'],
                                ],
                            ],
                        ],
                    ],
                ],
                [
                    [
                        '$set' => [
                            'active_requests' => ['$add' => ['$active_requests', 1]],
                            'active_reservation_id' => $reservationId,
                            'active_started_at_ts' => $nowTs,
                            'daily_reserved_tokens' => ['$add' => ['$daily_reserved_tokens', $reservedTokens]],
                            'window_reserved_tokens' => ['$add' => ['$window_reserved_tokens', $reservedTokens]],
                            'monthly_reserved_cost_idr' => ['$add' => ['$monthly_reserved_cost_idr', $reservedCostIdr]],
                            'window_started_at_ts' => [
                                '$ifNull' => ['$window_started_at_ts', $nowTs],
                            ],
                            'window_expires_at_ts' => [
                                '$ifNull' => ['$window_expires_at_ts', $windowExpiresAtTs],
                            ],
                            'minute_timestamps' => [
                                '$concatArrays' => [
                                    [
                                        '$filter' => [
                                            'input' => ['$ifNull' => ['$minute_timestamps', []]],
                                            'as' => 'ts',
                                            'cond' => ['$gte' => ['$$ts', $oneMinuteAgo]],
                                        ],
                                    ],
                                    [$nowTs],
                                ],
                            ],
                            'total_requests' => ['$add' => [['$ifNull' => ['$total_requests', 0]], 1]],
                        ],
                    ],
                ],
                ['returnDocument' => FindOneAndUpdate::RETURN_DOCUMENT_AFTER]
            );
        });

        if ($updated === null) {
            $doc = $this->fetchMongoDoc($accountId);
            $this->throwSpecificLimitException($doc, $now, $nowTs, $reservedTokens, $reservedCostIdr, $limits);
        }

        return [
            'reservation_id' => $reservationId,
            'reserved_tokens' => $reservedTokens,
            'reserved_cost_idr' => $reservedCostIdr,
        ];
    }

    /**
     * @param  array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}  $reservation
     * @return array<string, mixed>
     */
    private function settleInMongo(
        string $accountId,
        array $reservation,
        string $monthKey,
        string $dayKey,
        int $actualTokens,
        float $actualCostIdr
    ): array {
        $reservedTokens = (int) $reservation['reserved_tokens'];
        $reservedCostIdr = (float) $reservation['reserved_cost_idr'];

        AiAccountQuota::raw(function ($collection) use (
            $accountId,
            $reservation,
            $monthKey,
            $dayKey,
            $reservedTokens,
            $reservedCostIdr,
            $actualTokens,
            $actualCostIdr
        ) {
            return $collection->findOneAndUpdate(
                [
                    'account_id' => $accountId,
                    'active_reservation_id' => $reservation['reservation_id'],
                ],
                [
                    [
                        '$set' => [
                            'active_requests' => 0,
                            'active_reservation_id' => null,
                            'active_started_at_ts' => null,
                            'daily_reserved_tokens' => [
                                '$max' => [0, ['$subtract' => ['$daily_reserved_tokens', $reservedTokens]]],
                            ],
                            'window_reserved_tokens' => [
                                '$max' => [0, ['$subtract' => ['$window_reserved_tokens', $reservedTokens]]],
                            ],
                            'monthly_reserved_cost_idr' => [
                                '$max' => [0, ['$subtract' => ['$monthly_reserved_cost_idr', $reservedCostIdr]]],
                            ],
                            'daily_tokens' => [
                                '$cond' => [
                                    ['$eq' => ['$daily_period', $dayKey]],
                                    ['$add' => ['$daily_tokens', $actualTokens]],
                                    '$daily_tokens',
                                ],
                            ],
                            'window_tokens' => ['$add' => ['$window_tokens', $actualTokens]],
                            'monthly_cost_idr' => [
                                '$cond' => [
                                    ['$eq' => ['$monthly_period', $monthKey]],
                                    ['$add' => ['$monthly_cost_idr', $actualCostIdr]],
                                    '$monthly_cost_idr',
                                ],
                            ],
                            'total_tokens_all_time' => [
                                '$add' => [['$ifNull' => ['$total_tokens_all_time', 0]], $actualTokens],
                            ],
                            'total_cost_idr_all_time' => [
                                '$add' => [['$ifNull' => ['$total_cost_idr_all_time', 0]], $actualCostIdr],
                            ],
                        ],
                    ],
                ]
            );
        });

        return $this->getQuotaStatus($accountId);
    }

    private function ensureMongoDoc(string $accountId, string $monthKey, string $dayKey): void
    {
        AiAccountQuota::raw(function ($collection) use ($accountId, $monthKey, $dayKey) {
            return $collection->updateOne(
                ['account_id' => $accountId],
                [
                    '$setOnInsert' => [
                        'account_id' => $accountId,
                        'monthly_period' => $monthKey,
                        'monthly_cost_idr' => 0.0,
                        'monthly_reserved_cost_idr' => 0.0,
                        'daily_period' => $dayKey,
                        'daily_tokens' => 0,
                        'daily_reserved_tokens' => 0,
                        'window_started_at_ts' => null,
                        'window_expires_at_ts' => null,
                        'window_tokens' => 0,
                        'window_reserved_tokens' => 0,
                        'minute_timestamps' => [],
                        'active_requests' => 0,
                        'active_reservation_id' => null,
                        'active_started_at_ts' => null,
                        'total_requests' => 0,
                        'total_tokens_all_time' => 0,
                        'total_cost_idr_all_time' => 0.0,
                    ],
                ],
                ['upsert' => true]
            );
        });
    }

    /**
     * @param  array<string, mixed>  $limits
     */
    private function resetExpiredMongoPeriods(
        string $accountId,
        int $nowTs,
        string $monthKey,
        string $dayKey,
        array $limits
    ): void {
        AiAccountQuota::raw(function ($collection) use ($accountId, $nowTs, $monthKey, $dayKey, $limits) {
            // Reset bulanan bila berganti bulan
            $collection->updateOne(
                ['account_id' => $accountId, 'monthly_period' => ['$ne' => $monthKey]],
                [
                    '$set' => [
                        'monthly_period' => $monthKey,
                        'monthly_cost_idr' => 0.0,
                        'monthly_reserved_cost_idr' => 0.0,
                    ],
                ]
            );

            // Reset harian pukul 00:00 waktu lokal cafe (tanpa akumulasi)
            $collection->updateOne(
                ['account_id' => $accountId, 'daily_period' => ['$ne' => $dayKey]],
                [
                    '$set' => [
                        'daily_period' => $dayKey,
                        'daily_tokens' => 0,
                        'daily_reserved_tokens' => 0,
                    ],
                ]
            );

            // Reset jendela 5 jam bila sudah kedaluwarsa
            $collection->updateOne(
                [
                    'account_id' => $accountId,
                    'window_expires_at_ts' => ['$ne' => null, '$lte' => $nowTs],
                ],
                [
                    '$set' => [
                        'window_started_at_ts' => null,
                        'window_expires_at_ts' => null,
                        'window_tokens' => 0,
                        'window_reserved_tokens' => 0,
                    ],
                ]
            );

            // Bebaskan stale lock jika proses sebelumnya crash > TTL
            $staleCutoff = $nowTs - $limits['active_request_ttl_seconds'];
            $collection->updateOne(
                [
                    'account_id' => $accountId,
                    'active_requests' => ['$gt' => 0],
                    'active_started_at_ts' => ['$ne' => null, '$lte' => $staleCutoff],
                ],
                [
                    '$set' => [
                        'active_requests' => 0,
                        'active_reservation_id' => null,
                        'active_started_at_ts' => null,
                        'daily_reserved_tokens' => 0,
                        'window_reserved_tokens' => 0,
                        'monthly_reserved_cost_idr' => 0.0,
                    ],
                ]
            );
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function fetchMongoDoc(string $accountId): array
    {
        $model = AiAccountQuota::where('account_id', $accountId)->first();

        return $model ? $model->toArray() : [];
    }

    /**
     * @param  array<string, mixed>  $limits
     * @return array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}
     */
    private function reserveInMemory(
        string $accountId,
        string $reservationId,
        Carbon $now,
        int $nowTs,
        string $monthKey,
        string $dayKey,
        int $reservedTokens,
        float $reservedCostIdr,
        array $limits
    ): array {
        $doc = $this->ensureMemoryDoc($accountId, $monthKey, $dayKey);
        $doc = $this->normalizeMemoryDocPeriods($accountId, $doc, $nowTs, $monthKey, $dayKey, $limits);

        $oneMinuteAgo = $nowTs - 60;
        $recentTimestamps = array_values(array_filter(
            $doc['minute_timestamps'] ?? [],
            static fn ($ts): bool => (int) $ts >= $oneMinuteAgo
        ));

        $canProceed = (int) $doc['active_requests'] < $limits['max_active_requests']
            && count($recentTimestamps) < $limits['max_messages_per_minute']
            && ((int) $doc['daily_tokens'] + (int) $doc['daily_reserved_tokens'] + $reservedTokens) <= $limits['daily_tokens']
            && ((int) $doc['window_tokens'] + (int) $doc['window_reserved_tokens'] + $reservedTokens) <= $limits['window_tokens']
            && ((float) $doc['monthly_cost_idr'] + (float) $doc['monthly_reserved_cost_idr'] + $reservedCostIdr) <= $limits['monthly_cost_idr'];

        if (! $canProceed) {
            $this->memoryStore[$accountId] = $doc;
            $this->throwSpecificLimitException($doc, $now, $nowTs, $reservedTokens, $reservedCostIdr, $limits);
        }

        $recentTimestamps[] = $nowTs;
        $doc['active_requests'] = (int) $doc['active_requests'] + 1;
        $doc['active_reservation_id'] = $reservationId;
        $doc['active_started_at_ts'] = $nowTs;
        $doc['daily_reserved_tokens'] = (int) $doc['daily_reserved_tokens'] + $reservedTokens;
        $doc['window_reserved_tokens'] = (int) $doc['window_reserved_tokens'] + $reservedTokens;
        $doc['monthly_reserved_cost_idr'] = (float) $doc['monthly_reserved_cost_idr'] + $reservedCostIdr;
        if ($doc['window_started_at_ts'] === null) {
            $doc['window_started_at_ts'] = $nowTs;
            $doc['window_expires_at_ts'] = $nowTs + ($limits['window_hours'] * 3600);
        }
        $doc['minute_timestamps'] = $recentTimestamps;
        $doc['total_requests'] = (int) ($doc['total_requests'] ?? 0) + 1;

        $this->memoryStore[$accountId] = $doc;

        return [
            'reservation_id' => $reservationId,
            'reserved_tokens' => $reservedTokens,
            'reserved_cost_idr' => $reservedCostIdr,
        ];
    }

    /**
     * @param  array{reservation_id: string, reserved_tokens: int, reserved_cost_idr: float}  $reservation
     * @return array<string, mixed>
     */
    private function settleInMemory(
        string $accountId,
        array $reservation,
        string $monthKey,
        string $dayKey,
        int $actualTokens,
        float $actualCostIdr
    ): array {
        $doc = $this->ensureMemoryDoc($accountId, $monthKey, $dayKey);

        if (($doc['active_reservation_id'] ?? null) === $reservation['reservation_id']) {
            $doc['active_requests'] = 0;
            $doc['active_reservation_id'] = null;
            $doc['active_started_at_ts'] = null;
            $doc['daily_reserved_tokens'] = max(0, (int) $doc['daily_reserved_tokens'] - (int) $reservation['reserved_tokens']);
            $doc['window_reserved_tokens'] = max(0, (int) $doc['window_reserved_tokens'] - (int) $reservation['reserved_tokens']);
            $doc['monthly_reserved_cost_idr'] = max(0.0, (float) $doc['monthly_reserved_cost_idr'] - (float) $reservation['reserved_cost_idr']);

            if ($doc['daily_period'] === $dayKey) {
                $doc['daily_tokens'] = (int) $doc['daily_tokens'] + $actualTokens;
            }
            $doc['window_tokens'] = (int) $doc['window_tokens'] + $actualTokens;
            if ($doc['monthly_period'] === $monthKey) {
                $doc['monthly_cost_idr'] = round((float) $doc['monthly_cost_idr'] + $actualCostIdr, 4);
            }
            $doc['total_tokens_all_time'] = (int) ($doc['total_tokens_all_time'] ?? 0) + $actualTokens;
            $doc['total_cost_idr_all_time'] = round((float) ($doc['total_cost_idr_all_time'] ?? 0) + $actualCostIdr, 4);

            $this->memoryStore[$accountId] = $doc;
        }

        return $this->getQuotaStatus($accountId);
    }

    /**
     * @return array<string, mixed>
     */
    private function ensureMemoryDoc(string $accountId, string $monthKey, string $dayKey): array
    {
        if (! isset($this->memoryStore[$accountId])) {
            $this->memoryStore[$accountId] = [
                'account_id' => $accountId,
                'monthly_period' => $monthKey,
                'monthly_cost_idr' => 0.0,
                'monthly_reserved_cost_idr' => 0.0,
                'daily_period' => $dayKey,
                'daily_tokens' => 0,
                'daily_reserved_tokens' => 0,
                'window_started_at_ts' => null,
                'window_expires_at_ts' => null,
                'window_tokens' => 0,
                'window_reserved_tokens' => 0,
                'minute_timestamps' => [],
                'active_requests' => 0,
                'active_reservation_id' => null,
                'active_started_at_ts' => null,
                'total_requests' => 0,
                'total_tokens_all_time' => 0,
                'total_cost_idr_all_time' => 0.0,
            ];
        }

        return $this->memoryStore[$accountId];
    }

    /**
     * @param  array<string, mixed>  $doc
     * @param  array<string, mixed>  $limits
     * @return array<string, mixed>
     */
    private function normalizeMemoryDocPeriods(
        string $accountId,
        array $doc,
        int $nowTs,
        string $monthKey,
        string $dayKey,
        array $limits
    ): array {
        if (($doc['monthly_period'] ?? '') !== $monthKey) {
            $doc['monthly_period'] = $monthKey;
            $doc['monthly_cost_idr'] = 0.0;
            $doc['monthly_reserved_cost_idr'] = 0.0;
        }

        if (($doc['daily_period'] ?? '') !== $dayKey) {
            $doc['daily_period'] = $dayKey;
            $doc['daily_tokens'] = 0;
            $doc['daily_reserved_tokens'] = 0;
        }

        if ($doc['window_expires_at_ts'] !== null && (int) $doc['window_expires_at_ts'] <= $nowTs) {
            $doc['window_started_at_ts'] = null;
            $doc['window_expires_at_ts'] = null;
            $doc['window_tokens'] = 0;
            $doc['window_reserved_tokens'] = 0;
        }

        $staleCutoff = $nowTs - $limits['active_request_ttl_seconds'];
        if ((int) ($doc['active_requests'] ?? 0) > 0 && $doc['active_started_at_ts'] !== null && (int) $doc['active_started_at_ts'] <= $staleCutoff) {
            $doc['active_requests'] = 0;
            $doc['active_reservation_id'] = null;
            $doc['active_started_at_ts'] = null;
            $doc['daily_reserved_tokens'] = 0;
            $doc['window_reserved_tokens'] = 0;
            $doc['monthly_reserved_cost_idr'] = 0.0;
        }

        $this->memoryStore[$accountId] = $doc;

        return $doc;
    }

    /**
     * @param  array<string, mixed>  $doc
     * @param  array<string, mixed>  $limits
     */
    private function throwSpecificLimitException(
        array $doc,
        Carbon $now,
        int $nowTs,
        int $reservedTokens,
        float $reservedCostIdr,
        array $limits
    ): never {
        $snapshot = $this->formatStatusSnapshot($doc, $now, $limits);
        $tz = (string) config('iris_quota.timezone', 'Asia/Makassar');

        if ((int) ($doc['active_requests'] ?? 0) >= $limits['max_active_requests']) {
            throw new QuotaExceededException(
                'Masih ada permintaan yang sedang diproses. Tunggu hingga selesai sebelum mengirim pesan baru.',
                'active_request',
                null,
                2,
                $snapshot
            );
        }

        $oneMinuteAgo = $nowTs - 60;
        $recent = array_values(array_filter(
            $doc['minute_timestamps'] ?? [],
            static fn ($ts): bool => (int) $ts >= $oneMinuteAgo
        ));
        if (count($recent) >= $limits['max_messages_per_minute']) {
            $oldest = (int) min($recent);
            $resetTs = $oldest + 60;
            $retryAfter = max(1, $resetTs - $nowTs);
            $resetAt = Carbon::createFromTimestamp($resetTs, $tz)->toIso8601String();

            throw new QuotaExceededException(
                "Terlalu banyak pesan (maksimal {$limits['max_messages_per_minute']} pesan per menit). Coba lagi dalam {$retryAfter} detik.",
                'rate_limit_minute',
                $resetAt,
                $retryAfter,
                $snapshot
            );
        }

        if (((float) ($doc['monthly_cost_idr'] ?? 0) + (float) ($doc['monthly_reserved_cost_idr'] ?? 0) + $reservedCostIdr) > $limits['monthly_cost_idr']) {
            $nextMonth = $now->copy()->addMonthNoOverflow()->startOfMonth();
            $retryAfter = max(1, $nextMonth->getTimestamp() - $nowTs);

            throw new QuotaExceededException(
                'Batas biaya bulanan Rp' . number_format($limits['monthly_cost_idr'], 0, ',', '.') . ' telah tercapai. Reset pada ' . $nextMonth->locale('id')->translatedFormat('d M Y H:i') . '.',
                'monthly_cost',
                $nextMonth->toIso8601String(),
                $retryAfter,
                $snapshot
            );
        }

        if (((int) ($doc['daily_tokens'] ?? 0) + (int) ($doc['daily_reserved_tokens'] ?? 0) + $reservedTokens) > $limits['daily_tokens']) {
            $nextMidnight = $now->copy()->addDay()->startOfDay();
            $retryAfter = max(1, $nextMidnight->getTimestamp() - $nowTs);

            throw new QuotaExceededException(
                'Kuota harian ' . number_format($limits['daily_tokens'], 0, ',', '.') . ' token telah habis. Reset pukul 00:00 waktu lokal.',
                'daily_tokens',
                $nextMidnight->toIso8601String(),
                $retryAfter,
                $snapshot
            );
        }

        $windowExpiresTs = $doc['window_expires_at_ts'] !== null
            ? (int) $doc['window_expires_at_ts']
            : $nowTs + ($limits['window_hours'] * 3600);
        $retryAfter = max(1, $windowExpiresTs - $nowTs);
        $resetCarbon = Carbon::createFromTimestamp($windowExpiresTs, $tz);

        throw new QuotaExceededException(
            'Kuota jendela ' . $limits['window_hours'] . ' jam (' . number_format($limits['window_tokens'], 0, ',', '.') . ' token) telah habis. Reset pukul ' . $resetCarbon->format('H:i') . '.',
            'window_tokens',
            $resetCarbon->toIso8601String(),
            $retryAfter,
            $snapshot
        );
    }

    /**
     * @param  array<string, mixed>  $doc
     * @param  array<string, mixed>  $limits
     * @return array<string, mixed>
     */
    private function formatStatusSnapshot(array $doc, Carbon $now, array $limits): array
    {
        $tz = (string) config('iris_quota.timezone', 'Asia/Makassar');
        $nextMidnight = $now->copy()->addDay()->startOfDay();
        $nextMonth = $now->copy()->addMonthNoOverflow()->startOfMonth();

        $windowUsed = (int) ($doc['window_tokens'] ?? 0) + (int) ($doc['window_reserved_tokens'] ?? 0);
        $dailyUsed = (int) ($doc['daily_tokens'] ?? 0) + (int) ($doc['daily_reserved_tokens'] ?? 0);
        $monthlyCostUsed = round((float) ($doc['monthly_cost_idr'] ?? 0) + (float) ($doc['monthly_reserved_cost_idr'] ?? 0), 2);

        $windowLimit = $limits['window_tokens'];
        $dailyLimit = $limits['daily_tokens'];
        $monthlyLimit = $limits['monthly_cost_idr'];

        $windowPct = $windowLimit > 0 ? min(100.0, round(($windowUsed / $windowLimit) * 100, 1)) : 0.0;
        $dailyPct = $dailyLimit > 0 ? min(100.0, round(($dailyUsed / $dailyLimit) * 100, 1)) : 0.0;
        $monthlyPct = $monthlyLimit > 0 ? min(100.0, round(($monthlyCostUsed / $monthlyLimit) * 100, 1)) : 0.0;

        $windowResetAt = $doc['window_expires_at_ts'] !== null
            ? Carbon::createFromTimestamp((int) $doc['window_expires_at_ts'], $tz)
            : null;

        return [
            'timezone' => $tz,
            'active_requests' => (int) ($doc['active_requests'] ?? 0),
            'window' => [
                'used_tokens' => $windowUsed,
                'limit_tokens' => $windowLimit,
                'percentage' => $windowPct,
                'hours' => $limits['window_hours'],
                'started_at' => $doc['window_started_at_ts'] !== null
                    ? Carbon::createFromTimestamp((int) $doc['window_started_at_ts'], $tz)->toIso8601String()
                    : null,
                'reset_at' => $windowResetAt?->toIso8601String(),
                'reset_label' => $windowResetAt ? $windowResetAt->format('H:i') : 'Saat pesan pertama',
                'is_exhausted' => $windowUsed >= $windowLimit,
            ],
            'daily' => [
                'used_tokens' => $dailyUsed,
                'limit_tokens' => $dailyLimit,
                'percentage' => $dailyPct,
                'reset_at' => $nextMidnight->toIso8601String(),
                'reset_label' => '00:00',
                'is_exhausted' => $dailyUsed >= $dailyLimit,
            ],
            'monthly' => [
                'used_cost_idr' => $monthlyCostUsed,
                'limit_cost_idr' => $monthlyLimit,
                'percentage' => $monthlyPct,
                'reset_at' => $nextMonth->toIso8601String(),
                'reset_label' => $nextMonth->locale('id')->translatedFormat('d M Y'),
                'is_exhausted' => $monthlyCostUsed >= $monthlyLimit,
            ],
            'limits' => [
                'max_input_chars' => $limits['max_input_chars'],
                'max_output_tokens' => $limits['max_output_tokens'],
                'max_messages_per_minute' => $limits['max_messages_per_minute'],
            ],
            'warning_80' => $windowPct >= 80.0 || $dailyPct >= 80.0 || $monthlyPct >= 80.0,
            'blocked_100' => $windowUsed >= $windowLimit || $dailyUsed >= $dailyLimit || $monthlyCostUsed >= $monthlyLimit,
        ];
    }
}
