<?php

namespace App\Models;

use MongoDB\Laravel\Eloquent\Model;

class AiAccountQuota extends Model
{
    protected $connection = 'mongodb';
    protected $collection = 'ai_account_quotas';

    protected $fillable = [
        'account_id',
        'monthly_period',
        'monthly_cost_idr',
        'monthly_reserved_cost_idr',
        'daily_period',
        'daily_tokens',
        'daily_reserved_tokens',
        'window_started_at_ts',
        'window_expires_at_ts',
        'window_tokens',
        'window_reserved_tokens',
        'minute_timestamps',
        'active_requests',
        'active_reservation_id',
        'active_started_at_ts',
        'total_requests',
        'total_tokens_all_time',
        'total_cost_idr_all_time',
    ];

    protected $casts = [
        'monthly_cost_idr' => 'float',
        'monthly_reserved_cost_idr' => 'float',
        'daily_tokens' => 'integer',
        'daily_reserved_tokens' => 'integer',
        'window_started_at_ts' => 'integer',
        'window_expires_at_ts' => 'integer',
        'window_tokens' => 'integer',
        'window_reserved_tokens' => 'integer',
        'minute_timestamps' => 'array',
        'active_requests' => 'integer',
        'active_started_at_ts' => 'integer',
        'total_requests' => 'integer',
        'total_tokens_all_time' => 'integer',
        'total_cost_idr_all_time' => 'float',
    ];

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'updatedAt';
}
