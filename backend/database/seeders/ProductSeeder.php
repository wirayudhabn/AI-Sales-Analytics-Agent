<?php

namespace Database\Seeders;

use App\Models\Product;
use App\Models\User;
use Illuminate\Database\Seeder;

class ProductSeeder extends Seeder
{
    public function run(): void
    {
        // Cari user dengan role 'cashier' (fallback ke email kasir@pos.com)
        $cashier = User::where('role', 'cashier')->first()
            ?? User::where('email', 'kasir@pos.com')->first();

        // Di mongodb/laravel-mongodb, $cashier->id atau (string) $cashier->_id menghasilkan string ObjectId
        $cashierId = $cashier ? (string) $cashier->_id : null;

        $products = [
            [
                'user_id' => $cashierId,
                'product_code' => 'KPI-001',
                'name' => 'Espresso',
                'image' => 'images/products/espresso.jpg',
                'category' => 'Kopi',
                'selling_price' => 18000,
                'cost_price' => 8000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'KPI-002',
                'name' => 'Cafe Latte',
                'image' => 'images/products/cafe-latte.jpg',
                'category' => 'Kopi',
                'selling_price' => 25000,
                'cost_price' => 12000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'KPI-003',
                'name' => 'Cappuccino',
                'image' => 'images/products/cappuccino.jpg',
                'category' => 'Kopi',
                'selling_price' => 23000,
                'cost_price' => 11000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'MNM-001',
                'name' => 'Matcha Latte',
                'image' => 'images/products/matcha-latte.jpg',
                'category' => 'Minuman',
                'selling_price' => 28000,
                'cost_price' => 14000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'MNM-002',
                'name' => 'Lemon Tea',
                'image' => 'images/products/lemon-tea.jpg',
                'category' => 'Minuman',
                'selling_price' => 15000,
                'cost_price' => 6000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'MKN-001',
                'name' => 'Chicken Rice',
                'image' => 'images/products/chicken-rice.jpg',
                'category' => 'Makanan',
                'selling_price' => 30000,
                'cost_price' => 18000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'SNK-001',
                'name' => 'French Fries',
                'image' => 'images/products/french-fries.jpg',
                'category' => 'Snack',
                'selling_price' => 18000,
                'cost_price' => 9000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'SNK-002',
                'name' => 'Chocolate Cookies',
                'image' => 'images/products/chocolate-cookies.jpg',
                'category' => 'Snack',
                'selling_price' => 12000,
                'cost_price' => 5000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'DST-001',
                'name' => 'Chocolate Cake',
                'image' => 'images/products/chocolate-cake.jpg',
                'category' => 'Dessert',
                'selling_price' => 22000,
                'cost_price' => 10000,
                'is_active' => true,
            ],
            [
                'user_id' => $cashierId,
                'product_code' => 'DST-002',
                'name' => 'Cheesecake',
                'image' => 'images/products/cheesecake.jpg',
                'category' => 'Dessert',
                'selling_price' => 27000,
                'cost_price' => 13000,
                'is_active' => true,
            ],
        ];

        foreach ($products as $product) {
            Product::updateOrCreate(
                ['product_code' => $product['product_code']],
                $product
            );
        }
    }
}
