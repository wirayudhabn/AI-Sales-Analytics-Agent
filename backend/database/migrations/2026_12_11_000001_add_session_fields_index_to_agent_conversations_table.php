<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::connection('mongodb')->table('agent_conversations', function (Blueprint $table) {
            $table->index(['user_id', 'last_message_at'], 'agent_conversations_user_last_msg_idx');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::connection('mongodb')->table('agent_conversations', function (Blueprint $table) {
            $table->dropIndex('agent_conversations_user_last_msg_idx');
        });
    }
};
