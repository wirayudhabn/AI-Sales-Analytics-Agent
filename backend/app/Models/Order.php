<?php

namespace App\Models;

use MongoDB\Laravel\Eloquent\Model;

class Order extends Model
{
    protected $connection = 'mongodb';
    protected $collection = 'orders';

    protected $fillable = [
        'transaction_id',
        'offline_id',
        'source',
        'cashier_id',
        'cashier_name',
        'items',
        'total',
        'payment_method',
        'transaction_time',
        'deletion_status',
        'deletion_reason',
        'deletion_requested_by',
        'deletion_requested_at',
        'validated_by',
        'validated_at',
        'validator_note',
        'deleted_at',
    ];

    protected $casts = [
        'total' => 'float',
        'transaction_time' => 'datetime',
        'deletion_requested_at' => 'datetime',
        'validated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = null;
}
