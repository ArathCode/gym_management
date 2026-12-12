<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PosProductController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $values = $request->validate(['search' => ['nullable', 'string', 'max:255'], 'page' => ['nullable', 'integer', 'min:1']]);
        $products = Product::query()->where('is_active', true)->when($values['search'] ?? null, fn ($query, $search) => $query->where(fn ($query) => $query->where('name', 'like', '%'.$search.'%')->orWhere('sku', 'like', '%'.$search.'%')))->orderBy('name')->paginate(15, ['id', 'name', 'sku', 'sale_type', 'inventory_unit', 'sale_price', 'stock', 'portion_size', 'is_active']);

        return response()->json(['data' => $products->items(), 'meta' => ['current_page' => $products->currentPage(), 'per_page' => $products->perPage(), 'total' => $products->total(), 'last_page' => $products->lastPage()]]);
    }
}
