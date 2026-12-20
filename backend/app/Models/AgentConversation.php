<?php

namespace App\Models;

use MongoDB\Laravel\Eloquent\Model;

class AgentConversation extends Model
{
    protected $connection = 'mongodb';
    protected $collection = 'agent_conversations';

    protected $fillable = [
        'user_id',
        'session_id',
        'title',
        'last_message_at',
        'messages',
    ];

    protected $casts = [
        'messages' => 'array',
        'last_message_at' => 'datetime',
    ];

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'updatedAt';
}
