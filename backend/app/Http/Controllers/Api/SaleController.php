<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\InventoryMovement;
use App\Models\Member;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Support\FixedDecimal;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class SaleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:255'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'status' => ['nullable', 'in:completed,cancelled'],
            'payment_status' => ['nullable', 'in:pending,partial,paid'],
            'payment_method' => ['nullable', 'in:cash,card,transfer,other'],
            'has_balance' => ['nullable', 'boolean'],
            'member_id' => ['nullable', 'integer', 'exists:members,id'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $sales = Sale::query()
            ->with('member:id,public_code,barcode_value,first_name,last_name')
            ->when(isset($validated['search']), function ($query) use ($validated): void {
                $search = trim($validated['search']);
                $query->where(function ($query) use ($search): void {
                    if (ctype_digit($search)) {
                        $query->where('id', (int) $search);
                    }
                    $query->orWhereHas('member', function ($query) use ($search): void {
                        $query->where('first_name', 'like', '%'.$search.'%')
                            ->orWhere('last_name', 'like', '%'.$search.'%')
                            ->orWhere('public_code', 'like', '%'.$search.'%')
                            ->orWhere('barcode_value', 'like', '%'.$search.'%');
                    });
                });
            })
            ->when(isset($validated['from']), fn ($query) => $query->whereDate('sold_at', '>=', $validated['from']))
            ->when(isset($validated['to']), fn ($query) => $query->whereDate('sold_at', '<=', $validated['to']))
            ->when(isset($validated['status']), fn ($query) => $query->where('status', $validated['status']))
            ->when(isset($validated['payment_status']), fn ($query) => $query->where('payment_status', $validated['payment_status']))
            ->when(isset($validated['payment_method']), fn ($query) => $query->where('payment_method', $validated['payment_method']))
            ->when(isset($validated['member_id']), fn ($query) => $query->where('member_id', (int) $validated['member_id']))
            ->when(! empty($validated['has_balance']), fn ($query) => $query
                ->where('status', 'completed')
                ->where('pending_amount', '>', 0))
            ->orderByDesc('sold_at')
            ->orderByDesc('id')
            ->paginate((int) ($validated['per_page'] ?? 15));

        return response()->json([
            'data' => $sales->items(),
            'meta' => [
                'current_page' => $sales->currentPage(),
                'per_page' => $sales->perPage(),
                'total' => $sales->total(),
                'last_page' => $sales->lastPage(),
            ],
        ]);
    }

    public function show(Sale $sale): JsonResponse
    {
        return response()->json([
            'data' => $sale->load([
                'member',
                'items.product:id,name,sku,sale_type,inventory_unit,sale_price,stock,portion_size,is_active',
                'payments' => fn ($query) => $query->orderByDesc('paid_at')->orderByDesc('id'),
            ]),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'member_id' => ['nullable', 'exists:members,id'],
            'member_barcode' => ['nullable', 'string', 'max:255'],
            'payment_method' => ['required', 'string', 'in:cash,card,transfer,other'],
            'paid_amount' => ['nullable', 'numeric', 'min:0', 'regex:/^\d+(\.\d{1,2})?$/'],
            'reference' => ['nullable', 'string', 'max:255'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.product_id' => ['required', 'exists:products,id'],
            'items.*.quantity' => ['required', 'numeric', 'min:0.01', 'regex:/^\d+(\.\d{1,2})?$/'],
        ]);

        return DB::transaction(function () use ($validated) {
            $memberId = isset($validated['member_id']) ? (int) $validated['member_id'] : null;

            if ($memberId === null && ! empty($validated['member_barcode'])) {
                $barcode = trim((string) $validated['member_barcode']);
                $member = Member::query()->where('barcode_value', $barcode)->first();
                if (! $member) {
                    throw ValidationException::withMessages([
                        'member_barcode' => ['No se encontró ningún miembro con esa credencial.'],
                    ]);
                }
                $memberId = $member->id;
            }

            // Lock products in deterministic ID order to avoid deadlocks under concurrent sales.
            $uniqueProductIds = collect($validated['items'])
                ->pluck('product_id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->sort()
                ->values();

            $products = [];
            foreach ($uniqueProductIds as $productId) {
                $product = Product::query()->lockForUpdate()->findOrFail($productId);
                if (! $product->is_active) {
                    throw ValidationException::withMessages([
                        'items' => ['El producto '.$product->name.' no está activo para venta.'],
                    ]);
                }
                $products[$productId] = $product;
            }

            $subtotalCents = 0;
            $saleItems = [];
            $reservedStock = [];

            foreach ($validated['items'] as $item) {
                $productId = (int) $item['product_id'];
                $product = $products[$productId];
                $quantity = FixedDecimal::toMinorUnits($item['quantity']);
                $unitPriceCents = FixedDecimal::toMinorUnits($product->sale_price);
                $unitCostCents = FixedDecimal::toMinorUnits($product->cost_price ?? '0.00');
                $portionSize = FixedDecimal::toMinorUnits($product->portion_size);

                if (in_array($product->sale_type, ['piece', 'scoop'], true) && $quantity % 100 !== 0) {
                    throw ValidationException::withMessages([
                        'items' => [$product->name.' must be sold in whole '.($product->sale_type === 'scoop' ? 'scoops' : 'pieces').'.'],
                    ]);
                }

                $inventoryQuantity = $product->sale_type === 'scoop'
                    ? intdiv(($quantity * $portionSize) + 50, 100)
                    : $quantity;

                $reservedStock[$productId] = ($reservedStock[$productId] ?? 0) + $inventoryQuantity;
                if (FixedDecimal::toMinorUnits($product->stock) < $reservedStock[$productId]) {
                    throw ValidationException::withMessages([
                        'items' => 'Insufficient stock for product '.$product->name,
                    ]);
                }

                $lineSubtotalCents = intdiv(($quantity * $unitPriceCents) + 50, 100);
                $subtotalCents += $lineSubtotalCents;

                $saleItems[] = [
                    'product_id' => $product->id,
                    'quantity' => $quantity,
                    'unit_price' => $unitPriceCents,
                    'unit_cost' => $unitCostCents,
                    'subtotal' => $lineSubtotalCents,
                    'inventory_quantity' => $inventoryQuantity,
                ];
            }

            $paidCents = array_key_exists('paid_amount', $validated) && $validated['paid_amount'] !== null
                ? FixedDecimal::toMinorUnits($validated['paid_amount'])
                : $subtotalCents;

            if ($paidCents > $subtotalCents) {
                throw ValidationException::withMessages([
                    'paid_amount' => ['El monto pagado no puede exceder el total de la venta.'],
                ]);
            }

            $pendingCents = $subtotalCents - $paidCents;

            if ($pendingCents > 0 && $memberId === null) {
                throw ValidationException::withMessages([
                    'member_id' => ['Debes relacionar un miembro para registrar una venta con pago parcial o saldo pendiente.'],
                ]);
            }

            $paymentStatus = $pendingCents === 0
                ? 'paid'
                : ($paidCents === 0 ? 'pending' : 'partial');

            $soldAt = Carbon::now();

            $sale = Sale::query()->create([
                'member_id' => $memberId,
                'subtotal' => FixedDecimal::fromMinorUnits($subtotalCents),
                'discount' => '0.00',
                'total' => FixedDecimal::fromMinorUnits($subtotalCents),
                'paid_amount' => FixedDecimal::fromMinorUnits($paidCents),
                'pending_amount' => FixedDecimal::fromMinorUnits($pendingCents),
                'payment_method' => $validated['payment_method'],
                'payment_status' => $paymentStatus,
                'status' => 'completed',
                'sold_at' => $soldAt,
            ]);

            if ($paidCents > 0) {
                SalePayment::query()->create([
                    'sale_id' => $sale->id,
                    'member_id' => $memberId,
                    'amount' => FixedDecimal::fromMinorUnits($paidCents),
                    'payment_method' => $validated['payment_method'],
                    'reference' => $validated['reference'] ?? null,
                    'status' => $pendingCents === 0 ? 'paid' : 'partial',
                    'paid_at' => $soldAt,
                ]);
            }

            foreach ($saleItems as $item) {
                $stockProduct = $products[$item['product_id']];
                $previousStock = FixedDecimal::toMinorUnits($stockProduct->stock);
                $newStock = $previousStock - $item['inventory_quantity'];

                $stockProduct->stock = FixedDecimal::fromMinorUnits($newStock);
                $stockProduct->save();

                $saleItem = SaleItem::query()->create([
                    'sale_id' => $sale->id,
                    'product_id' => $item['product_id'],
                    'quantity' => FixedDecimal::fromMinorUnits($item['quantity']),
                    'unit_price' => FixedDecimal::fromMinorUnits($item['unit_price']),
                    'unit_cost' => FixedDecimal::fromMinorUnits($item['unit_cost']),
                    'subtotal' => FixedDecimal::fromMinorUnits($item['subtotal']),
                    'inventory_quantity' => FixedDecimal::fromMinorUnits($item['inventory_quantity']),
                ]);

                InventoryMovement::query()->create([
                    'product_id' => $item['product_id'],
                    'type' => 'SALE',
                    'quantity' => FixedDecimal::fromMinorUnits($item['inventory_quantity']),
                    'previous_stock' => FixedDecimal::fromMinorUnits($previousStock),
                    'new_stock' => FixedDecimal::fromMinorUnits($newStock),
                    'reference_type' => Sale::class,
                    'reference_id' => $sale->id,
                    'notes' => 'Sale item '.$saleItem->id,
                ]);
            }

            return response()->json([
                'data' => $sale->load([
                    'member',
                    'items.product:id,name,sku,sale_type,inventory_unit,sale_price,stock,portion_size,is_active',
                    'payments' => fn ($query) => $query->orderByDesc('paid_at')->orderByDesc('id'),
                ]),
                'message' => 'Sale created successfully',
            ], 201);
        });
    }

    public function cancel(Sale $sale): JsonResponse
    {
        DB::transaction(function () use ($sale): void {
            $sale = Sale::query()->lockForUpdate()->with('items')->findOrFail($sale->id);

            if ($sale->status === 'cancelled') {
                throw new ConflictHttpException('This sale has already been cancelled.');
            }

            foreach ($sale->items as $item) {
                $product = Product::query()->lockForUpdate()->findOrFail($item->product_id);
                $previousStock = FixedDecimal::toMinorUnits($product->stock);
                $inventoryQuantity = FixedDecimal::toMinorUnits($item->inventory_quantity);
                $newStock = $previousStock + $inventoryQuantity;

                $product->update(['stock' => FixedDecimal::fromMinorUnits($newStock)]);

                InventoryMovement::query()->create([
                    'product_id' => $product->id,
                    'type' => 'CANCELLATION',
                    'quantity' => FixedDecimal::fromMinorUnits($inventoryQuantity),
                    'previous_stock' => FixedDecimal::fromMinorUnits($previousStock),
                    'new_stock' => FixedDecimal::fromMinorUnits($newStock),
                    'reference_type' => Sale::class,
                    'reference_id' => $sale->id,
                    'notes' => 'Sale cancelled; item '.$item->id.' returned to inventory',
                ]);
            }

            SalePayment::query()
                ->where('sale_id', $sale->id)
                ->where('status', '!=', 'cancelled')
                ->update(['status' => 'cancelled']);

            $sale->update([
                'status' => 'cancelled',
                'pending_amount' => '0.00',
            ]);
        });

        return response()->json([
            'data' => $sale->fresh([
                'member',
                'items.product:id,name,sku,sale_type,inventory_unit,sale_price,stock,portion_size,is_active',
                'payments' => fn ($query) => $query->orderByDesc('paid_at')->orderByDesc('id'),
            ]),
            'message' => 'Sale cancelled and inventory restored',
        ]);
    }
}
