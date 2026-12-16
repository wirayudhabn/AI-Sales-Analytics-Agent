<?php

namespace App\Exceptions;

use RuntimeException;

class QuotaExceededException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly string $limitType,
        public readonly ?string $resetAt = null,
        public readonly ?int $retryAfterSeconds = null,
        public readonly array $quotaSnapshot = []
    ) {
        parent::__construct($message, 429);
    }

    public function toResponseArray(): array
    {
        return [
            'success' => false,
            'message' => $this->getMessage(),
            'reason' => $this->getMessage(),
            'limit_type' => $this->limitType,
            'reset_at' => $this->resetAt,
            'retry_after_seconds' => $this->retryAfterSeconds,
            'quota' => $this->quotaSnapshot,
        ];
    }
}
