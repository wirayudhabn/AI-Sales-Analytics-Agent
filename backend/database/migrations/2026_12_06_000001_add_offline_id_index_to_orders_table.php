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
        Schema::connection('mongodb')->table('orders', function (Blueprint $table) {
            $table->unique('offline_id', 'orders_offline_id_unique', null, ['sparse' => true]);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::connection('mongodb')->table('orders', function (Blueprint $table) {
            $table->dropIndex('orders_offline_id_unique');
        });
    }
};
