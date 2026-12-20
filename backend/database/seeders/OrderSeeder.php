<?php

namespace Database\Seeders;

use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;

class OrderSeeder extends Seeder
{
    public function run(): void
    {
        $cashier = User::where('role', 'cashier')->first();

        if (!$cashier) {
            return;
        }

        $products = Product::where('is_active', true)->get()->values();

        if ($products->isEmpty()) {
            return;
        }

        $paymentMethods = ['qris', 'tunai', 'transfer'];

        // Jumlah transaksi per bulan (Jan - Des 2026) dibuat bervariasi agar grafik terlihat natural
        $monthlyTxCounts = [
            1 => 14,  // Januari
            2 => 18,  // Februari
            3 => 22,  // Maret
            4 => 19,  // April
            5 => 25,  // Mei
            6 => 28,  // Juni
            7 => 24,  // Juli
            8 => 30,  // Agustus
            9 => 27,  // September
            10 => 32, // Oktober
            11 => 36, // November
            12 => 6,  // Desember (khusus tanggal 1)
        ];

        $productCount = $products->count();
        $globalIndex = 1;

        foreach ($monthlyTxCounts as $month => $txCount) {
            for ($i = 1; $i <= $txCount; $i++) {
                // Khusus Desember hanya tanggal 1, bulan lain menyebar antara tanggal 1 - 28
                $day = ($month === 12) ? 1 : (($i * 3 + $month) % 28) + 1;

                // Jam operasional kafe: 08:00 - 21:45
                $hour = 8 + (($i * 2 + $month) % 14);
                $minute = ($i * 15) % 60;

                $txTime = Carbon::create(2026, $month, $day, $hour, $minute, 0);
                $txId = sprintf('TRX-%s-%04d', $txTime->format('Ymd'), $globalIndex);

                // Setiap transaksi berisi 1 sampai 3 item produk berbeda
                $itemCount = ($i % 3) + 1;
                $items = [];
                $total = 0.0;

                for ($j = 0; $j < $itemCount; $j++) {
                    $productIndex = ($globalIndex + $j * 3) % $productCount;
                    $product = $products[$productIndex];

                    $qty = (($i + $j) % 3) + 1;
                    $priceAtSale = (float) $product->selling_price;
                    $costAtSale = $product->cost_price !== null ? (float) $product->cost_price : null;

                    $items[] = [
                        'product_id' => (string) $product->getKey(),
                        'product_name' => (string) $product->name,
                        'category' => (string) $product->category,
                        'qty' => (int) $qty,
                        'price_at_sale' => $priceAtSale,
                        'cost_at_sale' => $costAtSale,
                    ];

                    $total += $priceAtSale * $qty;
                }

                Order::firstOrCreate(
                    ['transaction_id' => $txId],
                    [
                        'source' => 'pos',
                        'cashier_id' => (string) $cashier->getKey(),
                        'items' => $items,
                        'total' => $total,
                        'payment_method' => $paymentMethods[$globalIndex % count($paymentMethods)],
                        'transaction_time' => $txTime,
                    ]
                );

                $globalIndex++;
            }
        }
    }
}
