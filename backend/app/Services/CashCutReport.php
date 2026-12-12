<?php

namespace App\Services;

use App\Models\Payment;
use App\Models\Sale;
use App\Models\SalePayment;
use App\Models\User;
use App\Models\Visit;
use App\Support\FixedDecimal;
use Carbon\Carbon;

class CashCutReport
{
    private const METHODS = ['cash', 'card', 'transfer', 'other'];

    public function build(?string $date, User $actor): array
    {
        $timezone = 'America/Mexico_City';
        $storageTimezone = config('app.timezone');
        $localDay = $date
            ? Carbon::createFromFormat('Y-m-d', $date, $timezone)->startOfDay()
            : now()->setTimezone($timezone)->startOfDay();

        $targetDate = $localDay->toDateString();
        $startUtc = $localDay->copy()->setTimezone($storageTimezone);
        $endUtc = $localDay->copy()->addDay()->setTimezone($storageTimezone);
        $includeCosts = $actor->role === 'admin';

        $methods = [];
        foreach (self::METHODS as $method) {
            $methods[$method] = [
                'payment_method' => $method,
                'memberships_count' => 0,
                'memberships_cents' => 0,
                'pos_count' => 0,
                'pos_cents' => 0,
            ];
        }

        // 1. Membership payments collected on the target day.
        $membershipPayments = Payment::query()
            ->with([
                'member:id,public_code,first_name,last_name',
                'membership:id,membership_plan_id,total_amount,paid_amount,pending_amount',
                'membership.plan:id,name',
            ])
            ->whereIn('status', ['paid', 'partial'])
            ->where('paid_at', '>=', $startUtc)
            ->where('paid_at', '<', $endUtc)
            ->orderBy('paid_at')
            ->orderBy('id')
            ->get();

        $membershipsTotalCents = 0;
        $membershipPaymentRows = [];
        foreach ($membershipPayments as $payment) {
            $amountCents = FixedDecimal::toMinorUnits($payment->amount);
            $membershipsTotalCents += $amountCents;
            $method = array_key_exists($payment->payment_method, $methods) ? $payment->payment_method : 'other';
            $methods[$method]['memberships_count']++;
            $methods[$method]['memberships_cents'] += $amountCents;

            $membershipPaymentRows[] = [
                'id' => $payment->id,
                'paid_at' => $payment->paid_at?->copy()->setTimezone($timezone)->format('H:i'),
                'member_name' => $payment->member
                    ? trim($payment->member->first_name.' '.$payment->member->last_name)
                    : 'Socio #'.$payment->member_id,
                'member_code' => $payment->member?->public_code ?? '',
                'plan_name' => $payment->membership?->plan?->name ?? ($payment->membership_id ? 'Membresía #'.$payment->membership_id : '—'),
                'payment_method' => $payment->payment_method,
                'status' => $payment->status,
                'reference' => $payment->reference,
                'amount' => FixedDecimal::fromMinorUnits($amountCents),
            ];
        }

        // 2. POS payments collected on the target day (including installments for prior sales).
        $salePayments = SalePayment::query()
            ->with([
                'member:id,public_code,first_name,last_name',
                'sale:id,sold_at,total,paid_amount,pending_amount,payment_status',
            ])
            ->whereIn('status', ['paid', 'partial'])
            ->where('paid_at', '>=', $startUtc)
            ->where('paid_at', '<', $endUtc)
            ->orderBy('paid_at')
            ->orderBy('id')
            ->get();

        $posCollectedCents = 0;
        $posPaymentRows = [];
        foreach ($salePayments as $salePayment) {
            $amountCents = FixedDecimal::toMinorUnits($salePayment->amount);
            $posCollectedCents += $amountCents;
            $method = array_key_exists($salePayment->payment_method, $methods) ? $salePayment->payment_method : 'other';
            $methods[$method]['pos_count']++;
            $methods[$method]['pos_cents'] += $amountCents;

            $saleDate = $salePayment->sale?->sold_at?->copy()->setTimezone($timezone)->toDateString();

            $posPaymentRows[] = [
                'id' => $salePayment->id,
                'sale_id' => $salePayment->sale_id,
                'paid_at' => $salePayment->paid_at?->copy()->setTimezone($timezone)->format('H:i'),
                'member_name' => $salePayment->member
                    ? trim($salePayment->member->first_name.' '.$salePayment->member->last_name)
                    : 'Venta general',
                'payment_method' => $salePayment->payment_method,
                'status' => $salePayment->status,
                'reference' => $salePayment->reference,
                'is_prior_sale' => $saleDate !== null && $saleDate !== $targetDate,
                'amount' => FixedDecimal::fromMinorUnits($amountCents),
            ];
        }

        // Legacy completed paid sales without sale_payments rows.
        $legacyPaidSales = Sale::query()
            ->with('member:id,public_code,first_name,last_name')
            ->where('status', 'completed')
            ->where('payment_status', 'paid')
            ->whereDoesntHave('payments')
            ->where('sold_at', '>=', $startUtc)
            ->where('sold_at', '<', $endUtc)
            ->orderBy('sold_at')
            ->orderBy('id')
            ->get();

        foreach ($legacyPaidSales as $legacySale) {
            $amountCents = FixedDecimal::toMinorUnits($legacySale->total);
            $posCollectedCents += $amountCents;
            $method = array_key_exists($legacySale->payment_method, $methods) ? $legacySale->payment_method : 'other';
            $methods[$method]['pos_count']++;
            $methods[$method]['pos_cents'] += $amountCents;

            $posPaymentRows[] = [
                'id' => null,
                'sale_id' => $legacySale->id,
                'paid_at' => $legacySale->sold_at?->copy()->setTimezone($timezone)->format('H:i'),
                'member_name' => $legacySale->member
                    ? trim($legacySale->member->first_name.' '.$legacySale->member->last_name)
                    : 'Venta general',
                'payment_method' => $legacySale->payment_method,
                'status' => 'paid',
                'reference' => null,
                'is_prior_sale' => false,
                'amount' => FixedDecimal::fromMinorUnits($amountCents),
            ];
        }

        // 3. Completed POS sales created today (products sold, unit cost, profit, credit issued today).
        $completedSales = Sale::query()
            ->with([
                'member:id,public_code,first_name,last_name',
                'items.product:id,name,sku,sale_type,inventory_unit,cost_price',
            ])
            ->where('status', 'completed')
            ->where('sold_at', '>=', $startUtc)
            ->where('sold_at', '<', $endUtc)
            ->orderBy('sold_at')
            ->orderBy('id')
            ->get();

        $salesBilledCents = 0;
        $salesPendingTodayCents = 0;
        $productsCostTotalCents = 0;
        $groupedProducts = [];
        $pendingSalesRows = [];

        foreach ($completedSales as $sale) {
            $saleTotalCents = FixedDecimal::toMinorUnits($sale->total);
            $salePaidCents = FixedDecimal::toMinorUnits($sale->paid_amount);
            $salePendingCents = FixedDecimal::toMinorUnits($sale->pending_amount);

            $salesBilledCents += $saleTotalCents;
            $salesPendingTodayCents += $salePendingCents;

            if ($salePendingCents > 0) {
                $pendingSalesRows[] = [
                    'sale_id' => $sale->id,
                    'sold_at' => $sale->sold_at?->copy()->setTimezone($timezone)->format('H:i'),
                    'member_name' => $sale->member
                        ? trim($sale->member->first_name.' '.$sale->member->last_name)
                        : 'Sin miembro',
                    'member_code' => $sale->member?->public_code ?? '',
                    'total' => FixedDecimal::fromMinorUnits($saleTotalCents),
                    'paid_amount' => FixedDecimal::fromMinorUnits($salePaidCents),
                    'pending_amount' => FixedDecimal::fromMinorUnits($salePendingCents),
                    'payment_status' => $sale->payment_status,
                ];
            }

            foreach ($sale->items as $item) {
                $unitPriceCents = FixedDecimal::toMinorUnits($item->unit_price);
                $rawUnitCost = $item->unit_cost !== null ? $item->unit_cost : ($item->product?->cost_price ?? '0.00');
                $unitCostCents = FixedDecimal::toMinorUnits($rawUnitCost);
                $quantityMinor = FixedDecimal::toMinorUnits($item->quantity);
                $inventoryMinor = FixedDecimal::toMinorUnits($item->inventory_quantity);
                $lineSaleCents = FixedDecimal::toMinorUnits($item->subtotal);
                $lineCostCents = intdiv(($quantityMinor * $unitCostCents) + 50, 100);

                $productsCostTotalCents += $lineCostCents;

                $groupKey = $item->product_id.'|'.$unitPriceCents.'|'.($includeCosts ? $unitCostCents : '0');
                if (! isset($groupedProducts[$groupKey])) {
                    $groupedProducts[$groupKey] = [
                        'product_id' => $item->product_id,
                        'name' => $item->product?->name ?? 'Producto #'.$item->product_id,
                        'sku' => $item->product?->sku ?? '—',
                        'sale_type' => $item->product?->sale_type ?? 'piece',
                        'inventory_unit' => $item->product?->inventory_unit ?? 'unit',
                        'quantity_minor' => 0,
                        'inventory_minor' => 0,
                        'unit_price_cents' => $unitPriceCents,
                        'unit_cost_cents' => $unitCostCents,
                        'sale_total_cents' => 0,
                        'cost_total_cents' => 0,
                    ];
                }

                $groupedProducts[$groupKey]['quantity_minor'] += $quantityMinor;
                $groupedProducts[$groupKey]['inventory_minor'] += $inventoryMinor;
                $groupedProducts[$groupKey]['sale_total_cents'] += $lineSaleCents;
                $groupedProducts[$groupKey]['cost_total_cents'] += $lineCostCents;
            }
        }

        $productRows = collect($groupedProducts)
            ->sortBy('name')
            ->values()
            ->map(function (array $row) use ($includeCosts): array {
                $formatted = [
                    'product_id' => $row['product_id'],
                    'name' => $row['name'],
                    'sku' => $row['sku'],
                    'sale_type' => $row['sale_type'],
                    'inventory_unit' => $row['inventory_unit'],
                    'quantity' => FixedDecimal::fromMinorUnits($row['quantity_minor']),
                    'inventory_quantity' => FixedDecimal::fromMinorUnits($row['inventory_minor']),
                    'unit_price' => FixedDecimal::fromMinorUnits($row['unit_price_cents']),
                    'sale_total' => FixedDecimal::fromMinorUnits($row['sale_total_cents']),
                ];

                if ($includeCosts) {
                    $formatted['unit_cost'] = FixedDecimal::fromMinorUnits($row['unit_cost_cents']);
                    $formatted['cost_total'] = FixedDecimal::fromMinorUnits($row['cost_total_cents']);
                    $formatted['profit'] = FixedDecimal::fromMinorUnits($row['sale_total_cents'] - $row['cost_total_cents']);
                }

                return $formatted;
            })
            ->all();

        // 4. Cancelled sales & visits today.
        $cancelledSalesQuery = Sale::query()
            ->where('status', 'cancelled')
            ->where('sold_at', '>=', $startUtc)
            ->where('sold_at', '<', $endUtc);
        $cancelledSalesCount = (clone $cancelledSalesQuery)->count();
        $cancelledSalesTotalCents = FixedDecimal::toMinorUnits((string) (clone $cancelledSalesQuery)->sum('total'));

        $visitsCount = Visit::query()
            ->where('access_status', 'granted')
            ->where('checked_in_at', '>=', $startUtc)
            ->where('checked_in_at', '<', $endUtc)
            ->count();

        $byMethod = array_values(array_map(fn (array $entry): array => [
            'payment_method' => $entry['payment_method'],
            'memberships_count' => $entry['memberships_count'],
            'memberships_total' => FixedDecimal::fromMinorUnits($entry['memberships_cents']),
            'pos_count' => $entry['pos_count'],
            'pos_total' => FixedDecimal::fromMinorUnits($entry['pos_cents']),
            'total' => FixedDecimal::fromMinorUnits($entry['memberships_cents'] + $entry['pos_cents']),
        ], $methods));

        $summary = [
            'memberships_count' => count($membershipPaymentRows),
            'memberships_total' => FixedDecimal::fromMinorUnits($membershipsTotalCents),
            'pos_payments_count' => count($posPaymentRows),
            'pos_collected_total' => FixedDecimal::fromMinorUnits($posCollectedCents),
            'cash_in_total' => FixedDecimal::fromMinorUnits($membershipsTotalCents + $posCollectedCents),
            'sales_count' => $completedSales->count(),
            'sales_billed_total' => FixedDecimal::fromMinorUnits($salesBilledCents),
            'sales_pending_today' => FixedDecimal::fromMinorUnits($salesPendingTodayCents),
            'cancelled_sales_count' => $cancelledSalesCount,
            'cancelled_sales_total' => FixedDecimal::fromMinorUnits($cancelledSalesTotalCents),
            'visits_count' => $visitsCount,
        ];

        if ($includeCosts) {
            $summary['products_cost_total'] = FixedDecimal::fromMinorUnits($productsCostTotalCents);
            $summary['products_gross_profit'] = FixedDecimal::fromMinorUnits($salesBilledCents - $productsCostTotalCents);
        }

        return [
            'date' => $targetDate,
            'timezone' => $timezone,
            'generated_at' => now()->setTimezone($timezone)->format('Y-m-d H:i:s'),
            'generated_by' => $actor->name,
            'include_costs' => $includeCosts,
            'summary' => $summary,
            'by_method' => $byMethod,
            'products_sold' => $productRows,
            'membership_payments' => $membershipPaymentRows,
            'pos_payments' => $posPaymentRows,
            'pending_sales' => $pendingSalesRows,
        ];
    }
}
