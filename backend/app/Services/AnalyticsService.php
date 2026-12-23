<?php

namespace App\Services;

use App\Models\Order;
use App\Models\Product;
use Carbon\Carbon;
use MongoDB\BSON\UTCDateTime;

class AnalyticsService
{
  /**
   * Konversi rentang tanggal YYYY-MM-DD ke MongoDB UTCDateTime
   */
  public function dateRangeToUtc(string $startDate, string $endDate): array
  {
    $timezone = (string) config('app.timezone', 'Asia/Makassar');
    $start = Carbon::createFromFormat('Y-m-d', $startDate, $timezone)->startOfDay()->utc();
    $end = Carbon::createFromFormat('Y-m-d', $endDate, $timezone)->endOfDay()->utc();

    return [
      new UTCDateTime($start->getTimestampMs()),
      new UTCDateTime($end->getTimestampMs()),
    ];
  }

  /**
   * Helper untuk mapping product_id => product_code dari collection products
   */
  private function getProductCodeMap(): array
  {
    return Product::all()->mapWithKeys(function ($product) {
      return [(string) $product->_id => $product->product_code ?? null];
    })->all();
  }

  /**
   * 1. GET /api/v1/analytics/summary & get_sales_summary
   */
  public function getSalesSummary(string $startDate, string $endDate): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        [
          '$group' => [
            '_id' => null,
            'total_omzet' => ['$sum' => '$total'],
            'total_transactions' => ['$sum' => 1],
          ],
        ],
      ]);
    });

    $result = iterator_to_array($cursor)[0] ?? null;

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'total_omzet' => (int) ($result->total_omzet ?? 0),
      'total_transactions' => (int) ($result->total_transactions ?? 0),
    ];
  }

  /**
   * 2. GET /api/v1/analytics/best-selling & get_best_selling_products
   */
  public function getBestSellingProducts(string $startDate, string $endDate, int $limit = 5): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);
    $productCodes = $this->getProductCodeMap();

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc, $limit) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        ['$unwind' => '$items'],
        [
          '$group' => [
            '_id' => '$items.product_id',
            'product_name' => ['$first' => '$items.product_name'],
            'category' => ['$first' => '$items.category'],
            'total_qty' => ['$sum' => '$items.qty'],
            'total_revenue' => [
              '$sum' => ['$multiply' => ['$items.qty', '$items.price_at_sale']],
            ],
          ],
        ],
        ['$sort' => ['total_qty' => -1, 'total_revenue' => -1]],
        ['$limit' => $limit],
      ]);
    });

    $data = [];
    foreach ($cursor as $row) {
      $pid = (string) $row->_id;
      $data[] = [
        'product_id' => $pid,
        'product_code' => $productCodes[$pid] ?? null,
        'product_name' => $row->product_name,
        'category' => $row->category,
        'total_qty' => (int) $row->total_qty,
        'total_revenue' => (int) round((float) $row->total_revenue),
      ];
    }

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'limit' => $limit,
      'data' => $data,
    ];
  }

  /**
   * 3. GET /api/v1/analytics/low-margin & get_low_margin_products
   */
  public function getLowMarginProducts(string $startDate, string $endDate, float $threshold = 0.15): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);
    $productCodes = $this->getProductCodeMap();

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        ['$unwind' => '$items'],
        [
          '$match' => [
            'items.cost_at_sale' => ['$ne' => null, '$exists' => true],
            'items.price_at_sale' => ['$gt' => 0],
          ],
        ],
        [
          '$group' => [
            '_id' => '$items.product_id',
            'product_name' => ['$first' => '$items.product_name'],
            'category' => ['$first' => '$items.category'],
            'total_qty' => ['$sum' => '$items.qty'],
            'total_revenue' => [
              '$sum' => ['$multiply' => ['$items.qty', '$items.price_at_sale']],
            ],
            'total_cost' => [
              '$sum' => ['$multiply' => ['$items.qty', '$items.cost_at_sale']],
            ],
          ],
        ],
      ]);
    });

    $data = [];
    foreach ($cursor as $row) {
      $qty = (int) $row->total_qty;
      if ($qty <= 0) {
        continue;
      }

      $revenue = (float) $row->total_revenue;
      $cost = (float) $row->total_cost;
      $profit = $revenue - $cost;

      $avgSellingPrice = $revenue / $qty;
      $avgCostPrice = $cost / $qty;
      $marginPerUnit = $avgSellingPrice - $avgCostPrice;
      $marginRatio = $avgSellingPrice > 0 ? ($marginPerUnit / $avgSellingPrice) : 0;

      if ($marginRatio < $threshold) {
        $pid = (string) $row->_id;
        $data[] = [
          'product_id' => $pid,
          'product_code' => $productCodes[$pid] ?? null,
          'product_name' => $row->product_name,
          'category' => $row->category,
          'avg_selling_price' => (int) round($avgSellingPrice),
          'avg_cost_price' => (int) round($avgCostPrice),
          'margin_per_unit' => (int) round($marginPerUnit),
          'margin_percentage' => round($marginRatio * 100, 2),
          'total_qty' => $qty,
          'total_revenue' => (int) round($revenue),
          'total_profit' => (int) round($profit),
        ];
      }
    }

    // Urutkan dari margin paling kecil/minus
    usort($data, fn($a, $b) => $a['margin_percentage'] <=> $b['margin_percentage']);

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'threshold' => $threshold,
      'data' => $data,
    ];
  }

  /**
   * 4. GET /api/v1/analytics/sales-by-category & get_sales_by_category
   */
  public function getSalesByCategory(string $startDate, string $endDate): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        ['$unwind' => '$items'],
        [
          '$group' => [
            '_id' => '$items.category',
            'total_qty' => ['$sum' => '$items.qty'],
            'total_revenue' => [
              '$sum' => ['$multiply' => ['$items.qty', '$items.price_at_sale']],
            ],
          ],
        ],
        ['$sort' => ['total_revenue' => -1]],
      ]);
    });

    $data = [];
    $grandQty = 0;
    $grandRevenue = 0;

    foreach ($cursor as $row) {
      $qty = (int) $row->total_qty;
      $rev = (int) round((float) $row->total_revenue);

      $data[] = [
        'category' => $row->_id,
        'total_qty' => $qty,
        'total_revenue' => $rev,
      ];

      $grandQty += $qty;
      $grandRevenue += $rev;
    }

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'data' => $data,
      'totals' => [
        'total_qty' => $grandQty,
        'total_revenue' => $grandRevenue,
      ],
    ];
  }

  /**
   * 5. GET /api/v1/analytics/trend & get_sales_trend
   */
  public function getSalesTrend(
    string $startDate,
    string $endDate,
    string $interval = 'weekly',
    ?string $productId = null,
    ?string $category = null
  ): array {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);
    $timezone = config('app.timezone', 'Asia/Makassar');

    $dateFormat = match ($interval) {
      'daily' => '%Y-%m-%d',
      'monthly' => '%Y-%m',
      default => '%G-W%V', // ISO Week: contoh 2026-W40
    };

    $pipeline = [
      [
        '$match' => [
          'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
        ],
      ],
      ['$unwind' => '$items'],
    ];

    $itemFilter = [];
    if ($productId) {
      $itemFilter['items.product_id'] = $productId;
    }
    if ($category) {
      $itemFilter['items.category'] = $category;
    }
    if (!empty($itemFilter)) {
      $pipeline[] = ['$match' => $itemFilter];
    }

    $pipeline[] = [
      '$group' => [
        '_id' => [
          '$dateToString' => [
            'format' => $dateFormat,
            'date' => '$transaction_time',
            'timezone' => $timezone,
          ],
        ],
        'total_qty' => ['$sum' => '$items.qty'],
        'total_revenue' => [
          '$sum' => ['$multiply' => ['$items.qty', '$items.price_at_sale']],
        ],
        'transaction_ids' => ['$addToSet' => '$_id'],
      ],
    ];

    $pipeline[] = ['$sort' => ['_id' => 1]];

    $cursor = Order::raw(fn($collection) => $collection->aggregate($pipeline));

    $data = [];
    foreach ($cursor as $row) {
      $txList = is_array($row->transaction_ids)
        ? $row->transaction_ids
        : iterator_to_array($row->transaction_ids);

      $data[] = [
        'period' => $row->_id,
        'total_qty' => (int) $row->total_qty,
        'total_revenue' => (int) round((float) $row->total_revenue),
        'total_transactions' => count($txList),
      ];
    }

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'interval' => $interval,
      'filters' => [
        'product_id' => $productId,
        'category' => $category,
      ],
      'data' => $data,
    ];
  }

  /**
   * 6. GET /api/v1/analytics/peak-hours & get_peak_hours
   */
  public function getPeakHours(string $startDate, string $endDate): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);
    $timezone = config('app.timezone', 'Asia/Makassar');

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc, $timezone) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        [
          '$group' => [
            '_id' => [
              '$dateToString' => [
                'format' => '%H',
                'date' => '$transaction_time',
                'timezone' => $timezone,
              ],
            ],
            'total_transactions' => ['$sum' => 1],
            'total_omzet' => ['$sum' => '$total'],
          ],
        ],
        ['$sort' => ['_id' => 1]],
      ]);
    });

    $data = [];
    foreach ($cursor as $row) {
      $data[] = [
        'hour' => (string) $row->_id,
        'total_transactions' => (int) $row->total_transactions,
        'total_omzet' => (int) round((float) $row->total_omzet),
      ];
    }

    return [
      'start_date' => $startDate,
      'end_date' => $endDate,
      'data' => $data,
    ];
  }

  /**
   * 7. GET /api/v1/analytics/compare & compare_periods
   */
  public function comparePeriods(
    string $p1Start,
    string $p1End,
    string $p2Start,
    string $p2End
  ): array {
    $p1 = $this->getPeriodMetrics($p1Start, $p1End);
    $p2 = $this->getPeriodMetrics($p2Start, $p2End);

    return [
      'period1' => [
        'start_date' => $p1Start,
        'end_date' => $p1End,
        'total_omzet' => $p1['total_omzet'],
        'total_transactions' => $p1['total_transactions'],
        'total_qty' => $p1['total_qty'],
      ],
      'period2' => [
        'start_date' => $p2Start,
        'end_date' => $p2End,
        'total_omzet' => $p2['total_omzet'],
        'total_transactions' => $p2['total_transactions'],
        'total_qty' => $p2['total_qty'],
      ],
      'changes' => [
        'omzet_percentage' => $this->calcPercentageChange($p1['total_omzet'], $p2['total_omzet']),
        'transactions_percentage' => $this->calcPercentageChange($p1['total_transactions'], $p2['total_transactions']),
        'qty_percentage' => $this->calcPercentageChange($p1['total_qty'], $p2['total_qty']),
      ],
    ];
  }

  private function getPeriodMetrics(string $startDate, string $endDate): array
  {
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        [
          '$project' => [
            'total' => 1,
            'order_qty' => ['$sum' => '$items.qty'],
          ],
        ],
        [
          '$group' => [
            '_id' => null,
            'total_omzet' => ['$sum' => '$total'],
            'total_transactions' => ['$sum' => 1],
            'total_qty' => ['$sum' => '$order_qty'],
          ],
        ],
      ]);
    });

    $res = iterator_to_array($cursor)[0] ?? null;

    return [
      'total_omzet' => (int) ($res->total_omzet ?? 0),
      'total_transactions' => (int) ($res->total_transactions ?? 0),
      'total_qty' => (int) ($res->total_qty ?? 0),
    ];
  }

  private function calcPercentageChange(float $previous, float $current): float
  {
    if ($previous == 0.0) {
      return $current > 0.0 ? 100.0 : 0.0;
    }

    return round((($current - $previous) / $previous) * 100, 2);
  }

  /**
   * 8. GET /api/v1/analytics/anomalies & detect_sales_anomalies
   */
  public function detectSalesAnomalies(): array
  {
    // Window 4 minggu terakhir (28 hari hingga kemarin agar pekan terbaru lengkap)
    $endCarbon = Carbon::now()->subDay()->endOfDay();
    $startCarbon = (clone $endCarbon)->subDays(27)->startOfDay();
    $latestWeekStart = (clone $endCarbon)->subDays(6)->startOfDay();

    $startUtc = new UTCDateTime($startCarbon->copy()->utc()->getTimestampMs());
    $endUtc = new UTCDateTime($endCarbon->copy()->utc()->getTimestampMs());
    $latestWeekStartUtc = new UTCDateTime($latestWeekStart->copy()->utc()->getTimestampMs());

    $productCodes = $this->getProductCodeMap();

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc, $latestWeekStartUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        ['$unwind' => '$items'],
        [
          '$group' => [
            '_id' => '$items.product_id',
            'product_name' => ['$first' => '$items.product_name'],
            'category' => ['$first' => '$items.category'],
            'four_week_total_qty' => ['$sum' => '$items.qty'],
            'latest_week_qty' => [
              '$sum' => [
                '$cond' => [
                  ['$gte' => ['$transaction_time', $latestWeekStartUtc]],
                  '$items.qty',
                  0,
                ],
              ],
            ],
          ],
        ],
      ]);
    });

    $data = [];
    // Threshold deviasi >= 30% dianggap anomali (bisa disesuaikan)
    $anomalyThreshold = 30.0;

    foreach ($cursor as $row) {
      $fourWeekTotal = (float) $row->four_week_total_qty;
      $fourWeekAvg = round($fourWeekTotal / 4, 2);
      $latestWeekQty = (int) $row->latest_week_qty;

      if ($fourWeekAvg <= 0) {
        continue;
      }

      $deviation = round((($latestWeekQty - $fourWeekAvg) / $fourWeekAvg) * 100, 2);

      if (abs($deviation) >= $anomalyThreshold) {
        $pid = (string) $row->_id;
        $data[] = [
          'product_id' => $pid,
          'product_code' => $productCodes[$pid] ?? null,
          'product_name' => $row->product_name,
          'category' => $row->category,
          'latest_week_qty' => $latestWeekQty,
          'four_week_average' => $fourWeekAvg,
          'deviation_percentage' => $deviation,
          'status' => $deviation > 0 ? 'above' : 'below',
        ];
      }
    }

    usort($data, fn($a, $b) => abs($b['deviation_percentage']) <=> abs($a['deviation_percentage']));

    return [
      'analysis_window' => [
        'start_date' => $startCarbon->toDateString(),
        'end_date' => $endCarbon->toDateString(),
        'weeks' => 4,
      ],
      'generated_at' => now()->utc()->format('Y-m-d\TH:i:s.v\Z'),
      'data' => $data,
    ];
  }

  /**
   * 9. Laporan penjualan terstruktur & tervalidasi untuk AI Agent (KPI, perbandingan opsional, top 5, tabel lengkap)
   */
  public function getSalesReportData(string $startDate, string $endDate, int $productLimit = 50): array
  {
    $timezone = config('app.timezone', 'Asia/Makassar');
    $nowLocal = Carbon::now($timezone);
    $startCarbon = Carbon::createFromFormat('Y-m-d', $startDate, $timezone)->startOfDay();
    $endCarbon = Carbon::createFromFormat('Y-m-d', $endDate, $timezone)->endOfDay();

    if ($endCarbon->lt($startCarbon)) {
      [$startCarbon, $endCarbon] = [$endCarbon->copy()->startOfDay(), $startCarbon->copy()->endOfDay()];
      $startDate = $startCarbon->toDateString();
      $endDate = $endCarbon->toDateString();
    }

    $metrics = $this->getPeriodMetrics($startDate, $endDate);
    $totalOmzet = $metrics['total_omzet'];
    $totalTransactions = $metrics['total_transactions'];
    $totalQty = $metrics['total_qty'];

    // Ambil seluruh produk terjual pada rentang tanggal untuk peringkat & tabel akurat
    [$startUtc, $endUtc] = $this->dateRangeToUtc($startDate, $endDate);
    $productCodes = $this->getProductCodeMap();

    $cursor = Order::raw(function ($collection) use ($startUtc, $endUtc) {
      return $collection->aggregate([
        [
          '$match' => [
            'transaction_time' => ['$gte' => $startUtc, '$lte' => $endUtc],
            'deletion_status' => ['$ne' => 'approved'],
          ],
        ],
        ['$unwind' => '$items'],
        [
          '$group' => [
            '_id' => '$items.product_id',
            'product_name' => ['$first' => '$items.product_name'],
            'category' => ['$first' => '$items.category'],
            'total_qty' => ['$sum' => '$items.qty'],
            'total_revenue' => [
              '$sum' => ['$multiply' => ['$items.qty', '$items.price_at_sale']],
            ],
          ],
        ],
        ['$sort' => ['total_qty' => -1, 'total_revenue' => -1, 'product_name' => 1]],
      ]);
    });

    $allProducts = [];
    $rank = 1;
    foreach ($cursor as $row) {
      $pid = (string) $row->_id;
      $qty = (int) $row->total_qty;
      $revenue = (int) round((float) $row->total_revenue);
      $share = $totalOmzet > 0 ? round(($revenue / $totalOmzet) * 100, 1) : 0.0;

      $allProducts[] = [
        'rank' => $rank++,
        'product_id' => $pid,
        'product_code' => $productCodes[$pid] ?? null,
        'product_name' => (string) ($row->product_name ?? 'Produk'),
        'category' => (string) ($row->category ?? '-'),
        'total_qty' => $qty,
        'total_revenue' => $revenue,
        'revenue_share_percentage' => $share,
      ];
    }

    $totalDistinctProducts = count($allProducts);
    $tableRows = array_slice($allProducts, 0, max(1, $productLimit));
    $topProducts = array_slice($allProducts, 0, 5);

    $listedRevenueSum = array_sum(array_column($tableRows, 'total_revenue'));
    $listedQtySum = array_sum(array_column($tableRows, 'total_qty'));

    // Cek periode pembanding (panjang hari sama tepat sebelum startDate)
    $dayCount = (int) $startCarbon->diffInDays($endCarbon) + 1;
    $prevEnd = $startCarbon->copy()->subDay();
    $prevStart = $prevEnd->copy()->subDays($dayCount - 1);
    $prevMetrics = $this->getPeriodMetrics($prevStart->toDateString(), $prevEnd->toDateString());

    $hasComparisonData = $prevMetrics['total_transactions'] > 0
      || $prevMetrics['total_omzet'] > 0
      || $prevMetrics['total_qty'] > 0;

    $comparison = null;
    if ($hasComparisonData) {
      $comparisonLabel = ($startDate === $endDate && $startDate === $nowLocal->toDateString())
        ? 'kemarin'
        : $this->formatIndonesianPeriodLabel($prevStart, $prevEnd, $nowLocal);

      $comparison = [
        'label' => $comparisonLabel,
        'start_date' => $prevStart->toDateString(),
        'end_date' => $prevEnd->toDateString(),
        'previous_omzet' => $prevMetrics['total_omzet'],
        'previous_qty' => $prevMetrics['total_qty'],
        'previous_transactions' => $prevMetrics['total_transactions'],
        'omzet_percentage' => $this->calcPercentageChange($prevMetrics['total_omzet'], $totalOmzet),
        'qty_percentage' => $this->calcPercentageChange($prevMetrics['total_qty'], $totalQty),
        'transactions_percentage' => $this->calcPercentageChange($prevMetrics['total_transactions'], $totalTransactions),
      ];
    }

    $topProduct = $allProducts[0] ?? null;
    $isToday = $startDate === $endDate && $startDate === $nowLocal->toDateString();
    $isYesterday = $startDate === $endDate && $startDate === $nowLocal->copy()->subDay()->toDateString();

    if ($isToday) {
      $title = 'Penjualan hari ini, ' . $startCarbon->copy()->locale('id')->translatedFormat('d M Y');
    } elseif ($isYesterday) {
      $title = 'Penjualan kemarin, ' . $startCarbon->copy()->locale('id')->translatedFormat('d M Y');
    } elseif ($startDate === $endDate) {
      $title = 'Penjualan ' . $startCarbon->copy()->locale('id')->translatedFormat('d M Y');
    } else {
      $title = 'Penjualan ' . $startCarbon->copy()->locale('id')->translatedFormat('d M Y')
        . ' - ' . $endCarbon->copy()->locale('id')->translatedFormat('d M Y');
    }

    $tableScopeLabel = $totalDistinctProducts === 0
      ? 'Belum ada produk terjual pada periode ini'
      : ($totalDistinctProducts > count($tableRows)
        ? 'Total ' . count($tableRows) . ' produk teratas dari ' . $totalDistinctProducts . ' produk terjual'
        : 'Seluruh ' . $totalDistinctProducts . ' produk terjual pada periode ini');

    return [
      'type' => 'sales_report',
      'title' => $title,
      'period' => [
        'start_date' => $startDate,
        'end_date' => $endDate,
        'label' => $this->formatIndonesianPeriodLabel($startCarbon, $endCarbon, $nowLocal),
      ],
      'fetched_at' => $nowLocal->toIso8601String(),
      'fetched_at_label' => $nowLocal->format('H:i') . ' WITA',
      'is_empty' => $totalTransactions === 0 && $totalDistinctProducts === 0,
      'kpi' => [
        'total_omzet' => $totalOmzet,
        'total_qty' => $totalQty,
        'total_transactions' => $totalTransactions,
        'top_product' => $topProduct ? [
          'product_name' => $topProduct['product_name'],
          'category' => $topProduct['category'],
          'total_qty' => $topProduct['total_qty'],
          'total_revenue' => $topProduct['total_revenue'],
        ] : null,
      ],
      'comparison' => $comparison,
      'top_products' => $topProducts,
      'table_rows' => $tableRows,
      'table_summary' => [
        'scope_label' => $tableScopeLabel,
        'listed_count' => count($tableRows),
        'total_distinct_products' => $totalDistinctProducts,
        'listed_qty_sum' => $listedQtySum,
        'listed_revenue_sum' => $listedRevenueSum,
        'period_total_omzet' => $totalOmzet,
        'period_total_qty' => $totalQty,
      ],
      'follow_up_prompts' => [
        'Jam tersibuk',
        'Bandingkan dengan kemarin',
        'Produk kurang laku',
      ],
    ];
  }

  private function formatIndonesianPeriodLabel(Carbon $start, Carbon $end, Carbon $now): string
  {
    if ($start->isSameDay($end)) {
      if ($start->isSameDay($now)) {
        return 'Hari ini (' . $start->copy()->locale('id')->translatedFormat('d M Y') . ')';
      }
      if ($start->isSameDay($now->copy()->subDay())) {
        return 'Kemarin (' . $start->copy()->locale('id')->translatedFormat('d M Y') . ')';
      }
      return $start->copy()->locale('id')->translatedFormat('d M Y');
    }

    return $start->copy()->locale('id')->translatedFormat('d M Y')
      . ' – ' . $end->copy()->locale('id')->translatedFormat('d M Y');
  }
}
