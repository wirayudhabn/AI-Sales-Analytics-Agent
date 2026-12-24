<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

class UserSeeder extends Seeder
{
    public function run(): void
    {
        // Admin
        User::updateOrCreate(
            ['email' => 'admin@pos.com'],
            [
                'name' => 'Administrator',
                'password' => 'password123',
                'role' => 'owner',
                'is_active' => true,
            ]
        );

        // Kasir
        User::updateOrCreate(
            ['email' => 'kasir@pos.com'],
            [
                'name' => 'Kasir Utama',
                'password' => 'password123',
                'role' => 'cashier',
                'is_active' => true,
            ]
        );

        // Validator
        User::updateOrCreate(
            ['email' => 'validator@pos.com'],
            [
                'name' => 'Validator',
                'password' => 'password123',
                'role' => 'validator',
                'is_active' => true,
            ]
        );
    }
}
