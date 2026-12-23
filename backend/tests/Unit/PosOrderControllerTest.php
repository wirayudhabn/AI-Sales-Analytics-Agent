<?php

namespace Tests\Unit;

use App\Http\Controllers\PosOrderController;
use Carbon\Carbon;
use RuntimeException;
use Tests\TestCase;

class PosOrderControllerTest extends TestCase
{
    public function test_transaction_id_prefix_uses_application_timezone(): void
    {
        config(['app.timezone' => 'Asia/Makassar']);
        $controller = new PosOrderController();
        $method = new \ReflectionMethod($controller, 'transactionDatePrefix');
        $method->setAccessible(true);

        $prefix = $method->invoke(
            $controller,
            Carbon::parse('2026-12-22T18:30:00Z')
        );

        $this->assertSame('20261223', $prefix);
    }

    public function test_duplicate_key_exception_is_recognized(): void
    {
        $controller = new PosOrderController();
        $method = new \ReflectionMethod($controller, 'isDuplicateKeyException');
        $method->setAccessible(true);

        $this->assertTrue($method->invoke(
            $controller,
            new RuntimeException('E11000 duplicate key error', 11000)
        ));
    }
}
