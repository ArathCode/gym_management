<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Sale;
use App\Models\SalePayment;
use App\Support\FixedDecimal;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SalePaymentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:255'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'status' => ['nullable', 'in:partial,paid,cancelled'],
            'payment_method' => ['nullable', 'in:cash,card,transfer,other'],
            'member_id' => ['nullable', 'integer', 'exists:members,id'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $payments = SalePayment::query()
            ->with([
                'member:id,public_code,barcode_value,first_name,last_name',
                'sale:id,total,paid_amount,pending_amount,payment_status,status,sold_at',
            ])
            ->when(isset($validated['search']), function ($query) use ($validated): void {
                $search = trim($validated['search']);
                $query->where(function ($query) use ($search): void {
                    if (ctype_digit($search)) {
                        $query->where('sale_id', (int) $search);
                    }
                    $query->orWhereHas('member', function ($query) use ($search): void {
                        $query->where('first_name', 'like', '%'.$search.'%')
                            ->orWhere('last_name', 'like', '%'.$search.'%')
                            ->orWhere('public_code', 'like', '%'.$search.'%')
                            ->orWhere('barcode_value', 'like', '%'.$search.'%');
                    });
                });
            })
            ->when(isset($validated['from']), fn ($query) => $query->whereDate('paid_at', '>=', $validated['from']))
            ->when(isset($validated['to']), fn ($query) => $query->whereDate('paid_at', '<=', $validated['to']))
            ->when(isset($validated['status']), fn ($query) => $query->where('status', $validated['status']))
            ->when(isset($validated['payment_method']), fn ($query) => $query->where('payment_method', $validated['payment_method']))
            ->when(isset($validated['member_id']), fn ($query) => $query->where('member_id', (int) $validated['member_id']))
            ->orderByDesc('paid_at')
            ->orderByDesc('id')
            ->paginate((int) ($validated['per_page'] ?? 15));

        return response()->json([
            'data' => $payments->items(),
            'meta' => [
                'current_page' => $payments->currentPage(),
                'per_page' => $payments->perPage(),
                'total' => $payments->total(),
                'last_page' => $payments->lastPage(),
            ],
        ]);
    }

    public function indexForSale(Request $request, Sale $sale): JsonResponse
    {
        $validated = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $payments = $sale->payments()
            ->orderByDesc('paid_at')
            ->orderByDesc('id')
            ->paginate((int) ($validated['per_page'] ?? 15));

        return response()->json([
            'data' => $payments->items(),
            'meta' => [
                'current_page' => $payments->currentPage(),
                'per_page' => $payments->perPage(),
                'total' => $payments->total(),
                'last_page' => $payments->lastPage(),
            ],
        ]);
    }

    public function store(Request $request, Sale $sale): JsonResponse
    {
        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'gt:0', 'regex:/^\d+(\.\d{1,2})?$/'],
            'payment_method' => ['required', 'in:cash,card,transfer,other'],
            'reference' => ['nullable', 'string', 'max:255'],
        ]);

        $payment = DB::transaction(function () use ($sale, $validated): SalePayment {
            $sale = Sale::query()->lockForUpdate()->findOrFail($sale->id);

            if ($sale->status === 'cancelled') {
                throw ValidationException::withMessages([
                    'amount' => ['No se pueden registrar pagos en una venta cancelada.'],
                ]);
            }

            $amountCents = FixedDecimal::toMinorUnits($validated['amount']);
            $pendingCents = FixedDecimal::toMinorUnits($sale->pending_amount);

            if ($pendingCents <= 0 || $amountCents > $pendingCents) {
                throw ValidationException::withMessages([
                    'amount' => ['El pago no puede exceder el saldo pendiente de la venta.'],
                ]);
            }

            $paidCents = FixedDecimal::toMinorUnits($sale->paid_amount) + $amountCents;
            $newPendingCents = $pendingCents - $amountCents;
            $paymentStatus = $newPendingCents === 0 ? 'paid' : 'partial';

            $payment = SalePayment::query()->create([
                'sale_id' => $sale->id,
                'member_id' => $sale->member_id,
                'amount' => FixedDecimal::fromMinorUnits($amountCents),
                'payment_method' => $validated['payment_method'],
                'reference' => $validated['reference'] ?? null,
                'status' => $paymentStatus,
                'paid_at' => now(),
            ]);

            $sale->update([
                'paid_amount' => FixedDecimal::fromMinorUnits($paidCents),
                'pending_amount' => FixedDecimal::fromMinorUnits($newPendingCents),
                'payment_status' => $paymentStatus,
            ]);

            return $payment;
        });

        return response()->json([
            'data' => [
                'payment' => $payment,
                'sale' => $sale->fresh([
                    'member',
                    'items.product:id,name,sku,sale_type,inventory_unit,sale_price,stock,portion_size,is_active',
                    'payments' => fn ($query) => $query->orderByDesc('paid_at')->orderByDesc('id'),
                ]),
            ],
            'message' => 'Sale payment recorded successfully',
        ], 201);
    }
}
