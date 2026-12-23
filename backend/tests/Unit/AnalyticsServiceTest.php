<?php

namespace Tests\Unit;

use App\Services\AnalyticsService;
use Tests\TestCase;

class AnalyticsServiceTest extends TestCase
{
    public function test_date_range_is_converted_from_application_timezone_to_utc(): void
    {
        config(['app.timezone' => 'Asia/Makassar']);

        [$start, $end] = (new AnalyticsService())->dateRangeToUtc('2026-12-23', '2026-12-23');

        $this->assertSame('2026-12-22 16:00:00 +00:00', $start->toDateTime()->format('Y-m-d H:i:s P'));
        $this->assertSame('2026-12-23 16:00:00 +00:00', $end->toDateTime()->format('Y-m-d H:i:s P'));
    }
}
