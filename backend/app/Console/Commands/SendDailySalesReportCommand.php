<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\AnalyticsService;
use App\Services\TelegramService;
use Carbon\Carbon;
use Gemini\Data\GenerationConfig;
use Gemini\Laravel\Facades\Gemini;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Throwable;

class SendDailySalesReportCommand extends Command
{
    protected $signature = 'report:send-daily-sales {--date= : Tanggal laporan berformat YYYY-MM-DD}';

    protected $description = 'Mengirim laporan penjualan harian ke Telegram';

    public function __construct(
        private readonly AnalyticsService $analyticsService,
        private readonly TelegramService $telegramService
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $dateOption = $this->option('date');
        $targetDate = is_string($dateOption) && $dateOption !== ''
            ? $dateOption
            : now()->toDateString();

        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) {
            $this->error('Format --date tidak valid. Gunakan format YYYY-MM-DD.');
            return self::FAILURE;
        }

        try {
            $summary = $this->analyticsService->getSalesSummary($targetDate, $targetDate);
            $totalTransactions = (int) ($summary['total_transactions'] ?? 0);
            $totalOmzet = (int) ($summary['total_omzet'] ?? 0);

            $formattedDate = Carbon::parse($targetDate)
                ->locale('id')
                ->translatedFormat('l, d F Y');

            if ($totalTransactions === 0) {
                $message = "📊 <b>Laporan Penjualan Harian IndoCafe</b>\n"
                    . "📅 <code>{$formattedDate}</code>\n\n"
                    . "Belum ada transaksi yang tercatat hari ini.";

                $this->telegramService->sendMessage($message);
                $this->info("Laporan harian ({$targetDate}) berhasil dikirim (0 transaksi).");
                return self::SUCCESS;
            }

            $bestSelling = $this->analyticsService->getBestSellingProducts($targetDate, $targetDate, 5);
            $categories = $this->analyticsService->getSalesByCategory($targetDate, $targetDate);
            $peakHours = $this->analyticsService->getPeakHours($targetDate, $targetDate);

            $message = $this->buildReportMessage(
                $formattedDate,
                $totalTransactions,
                $totalOmzet,
                $bestSelling['data'] ?? [],
                $categories['data'] ?? [],
                $peakHours['data'] ?? []
            );

            $this->telegramService->sendMessage($message);
            $this->info("Laporan penjualan harian ({$targetDate}) berhasil dikirim ke Telegram.");

            return self::SUCCESS;
        } catch (Throwable $e) {
            Log::error('Gagal menjalankan SendDailySalesReportCommand', [
                'date' => $targetDate,
                'message' => $e->getMessage(),
            ]);

            $this->error('Gagal mengirim laporan harian: ' . $e->getMessage());
            return self::FAILURE;
        }
    }

    /**
     * @param array<int, array<string, mixed>> $bestProducts
     * @param array<int, array<string, mixed>> $categoryRows
     * @param array<int, array<string, mixed>> $hourRows
     */
    private function buildReportMessage(
        string $formattedDate,
        int $totalTransactions,
        int $totalOmzet,
        array $bestProducts,
        array $categoryRows,
        array $hourRows
    ): string {
        $lines = [
            "📊 <b>Laporan Penjualan Harian IndoCafe</b>",
            "📅 <code>{$formattedDate}</code>",
            "",
            "💰 <b>Ringkasan</b>",
            "• Total Omzet: <b>" . $this->formatRupiah($totalOmzet) . "</b>",
            "• Total Transaksi: <b>{$totalTransactions} transaksi</b>",
        ];

        if (! empty($bestProducts)) {
            $lines[] = "";
            $lines[] = "🏆 <b>Produk Terlaris</b>";
            foreach ($bestProducts as $index => $item) {
                $rank = $index + 1;
                $name = htmlspecialchars((string) ($item['product_name'] ?? '-'), ENT_QUOTES, 'UTF-8');
                $qty = (int) ($item['total_qty'] ?? 0);
                $rev = $this->formatRupiah((int) ($item['total_revenue'] ?? 0));
                $lines[] = "{$rank}. {$name} — {$qty}x ({$rev})";
            }
        }

        if (! empty($categoryRows)) {
            $lines[] = "";
            $lines[] = "📂 <b>Per Kategori</b>";
            foreach ($categoryRows as $cat) {
                $catName = htmlspecialchars((string) ($cat['category'] ?? 'Lainnya'), ENT_QUOTES, 'UTF-8');
                $qty = (int) ($cat['total_qty'] ?? 0);
                $rev = $this->formatRupiah((int) ($cat['total_revenue'] ?? 0));
                $lines[] = "• {$catName}: {$qty} item ({$rev})";
            }
        }

        $busiestHour = $this->findBusiestHour($hourRows);
        if ($busiestHour !== null) {
            $hourLabel = htmlspecialchars((string) $busiestHour['hour'], ENT_QUOTES, 'UTF-8');
            $hourTx = (int) $busiestHour['total_transactions'];
            $lines[] = "";
            $lines[] = "⏰ <b>Jam Tersibuk:</b> <code>{$hourLabel}:00</code> ({$hourTx} transaksi)";
        }

        $insight = $this->generateInsight($totalTransactions, $totalOmzet, $bestProducts, $busiestHour);
        if ($insight !== null) {
            $safeInsight = htmlspecialchars($insight, ENT_QUOTES, 'UTF-8');
            $lines[] = "";
            $lines[] = "💡 <i>Insight: {$safeInsight}</i>";
        }

        return implode("\n", $lines);
    }

    /**
     * @param array<int, array<string, mixed>> $hourRows
     * @return array<string, mixed>|null
     */
    private function findBusiestHour(array $hourRows): ?array
    {
        if (empty($hourRows)) {
            return null;
        }

        usort($hourRows, fn (array $a, array $b): int => ($b['total_transactions'] ?? 0) <=> ($a['total_transactions'] ?? 0));
        return $hourRows[0] ?? null;
    }

    /**
     * @param array<int, array<string, mixed>> $bestProducts
     * @param array<string, mixed>|null $busiestHour
     */
    private function generateInsight(
        int $totalTransactions,
        int $totalOmzet,
        array $bestProducts,
        ?array $busiestHour
    ): ?string {
        try {
            $topName = $bestProducts[0]['product_name'] ?? '-';
            $peak = $busiestHour ? ($busiestHour['hour'] . ':00') : '-';
            $prompt = "Berikan 1-2 kalimat insight bisnis singkat dalam Bahasa Indonesia untuk pemilik kafe berdasarkan data hari ini: "
                . "Omzet {$this->formatRupiah($totalOmzet)}, {$totalTransactions} transaksi, "
                . "produk terlaris {$topName}, jam tersibuk {$peak}.";

            $response = Gemini::generativeModel('gemini-2.5-flash')
                ->withGenerationConfig(new GenerationConfig(maxOutputTokens: 100))
                ->generateContent($prompt);

            $text = trim($response->text());
            return $text !== '' ? $text : null;
        } catch (Throwable $e) {
            Log::warning('Gagal generate insight Gemini untuk laporan harian', [
                'message' => $e->getMessage(),
            ]);
            return null;
        }
    }

    private function formatRupiah(int $amount): string
    {
        return 'Rp' . number_format($amount, 0, ',', '.');
    }
}
