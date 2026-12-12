<?php

namespace Tests\Feature;

use App\Models\Member;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SaleCreditAndPaymentsApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withToken(User::factory()->create()->createToken('test')->plainTextToken);
    }

    public function test_partial_or_unpaid_sale_requires_linked_member(): void
    {
        $product = $this->createProduct(stock: 5, price: 50);

        $this->postJson('/api/sales', [
            'payment_method' => 'cash',
            'paid_amount' => '20.00',
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertUnprocessable()->assertJsonValidationErrors('member_id');

        $this->postJson('/api/sales', [
            'payment_method' => 'cash',
            'paid_amount' => '0.00',
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertUnprocessable()->assertJsonValidationErrors('member_id');

        $this->assertDatabaseCount('sales', 0);
        $this->assertSame('5.00', $product->fresh()->stock);
    }

    public function test_member_barcode_lookup_and_partial_sale_payments_flow(): void
    {
        $member = Member::query()->create([
            'public_code' => 'M-CREDIT1',
            'barcode_value' => 'MBRCREDIT1234',
            'first_name' => 'Diego',
            'last_name' => 'Torres',
            'status' => 'active',
        ]);
        $product = $this->createProduct(stock: 10, price: 50);

        $this->getJson('/api/members/lookup?barcode=MBRCREDIT1234')
            ->assertOk()
            ->assertJsonPath('data.id', $member->id);

        $this->getJson('/api/members/lookup?barcode=MBRDOESNOTEX1')
            ->assertNotFound();

        $sale = $this->postJson('/api/sales', [
            'member_id' => $member->id,
            'payment_method' => 'cash',
            'paid_amount' => '40.00',
            'reference' => 'ANTICIPO-1',
            'items' => [['product_id' => $product->id, 'quantity' => 2]],
        ])->assertCreated();

        $sale->assertJsonPath('data.total', '100.00')
            ->assertJsonPath('data.paid_amount', '40.00')
            ->assertJsonPath('data.pending_amount', '60.00')
            ->assertJsonPath('data.payment_status', 'partial')
            ->assertJsonPath('data.member.id', $member->id)
            ->assertJsonCount(1, 'data.payments');

        $saleId = $sale->json('data.id');
        $this->assertSame('8.00', $product->fresh()->stock);
        $this->assertDatabaseCount('payments', 0);
        $this->assertDatabaseCount('sale_payments', 1);

        // Cash received today in Dashboard must reflect only the $40 actually paid, not $100.
        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('data.income_today.pos', '40.00')
            ->assertJsonPath('data.income_today.memberships', '0.00');

        // Overpayment must be rejected.
        $this->postJson('/api/sales/'.$saleId.'/payments', [
            'amount' => '70.00',
            'payment_method' => 'transfer',
        ])->assertUnprocessable()->assertJsonValidationErrors('amount');

        // Pay remaining $60 balance.
        $this->postJson('/api/sales/'.$saleId.'/payments', [
            'amount' => '60.00',
            'payment_method' => 'transfer',
            'reference' => 'LIQ-2',
        ])->assertCreated()
            ->assertJsonPath('data.payment.status', 'paid')
            ->assertJsonPath('data.sale.paid_amount', '100.00')
            ->assertJsonPath('data.sale.pending_amount', '0.00')
            ->assertJsonPath('data.sale.payment_status', 'paid');

        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('data.income_today.pos', '100.00');

        $this->getJson('/api/sale-payments?member_id='.$member->id)
            ->assertOk()
            ->assertJsonCount(2, 'data');
    }

    public function test_unpaid_credit_sale_deducts_stock_and_records_zero_cash_until_paid(): void
    {
        $member = Member::query()->create([
            'public_code' => 'M-FIADO1',
            'barcode_value' => 'MBRFIADO99999',
            'first_name' => 'Sofia',
            'last_name' => 'Mendez',
            'status' => 'active',
        ]);
        $product = $this->createProduct(stock: 5, price: 35);

        $sale = $this->postJson('/api/sales', [
            'member_barcode' => 'MBRFIADO99999',
            'payment_method' => 'cash',
            'paid_amount' => '0.00',
            'items' => [['product_id' => $product->id, 'quantity' => 2]],
        ])->assertCreated();

        $sale->assertJsonPath('data.total', '70.00')
            ->assertJsonPath('data.paid_amount', '0.00')
            ->assertJsonPath('data.pending_amount', '70.00')
            ->assertJsonPath('data.payment_status', 'pending')
            ->assertJsonPath('data.member.id', $member->id);

        $this->assertSame('3.00', $product->fresh()->stock);
        $this->assertDatabaseCount('sale_payments', 0);

        $this->getJson('/api/sales?has_balance=1')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $sale->json('data.id'));

        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('data.income_today.pos', '0.00');
    }

    public function test_cancelling_partial_sale_cancels_payments_clears_debt_and_restores_stock(): void
    {
        $member = Member::query()->create([
            'public_code' => 'M-CANCEL1',
            'barcode_value' => 'MBRCANC123456',
            'first_name' => 'Luis',
            'last_name' => 'Vega',
            'status' => 'active',
        ]);
        $product = $this->createProduct(stock: 4, price: 100);

        $saleId = $this->postJson('/api/sales', [
            'member_id' => $member->id,
            'payment_method' => 'cash',
            'paid_amount' => '40.00',
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertCreated()->json('data.id');

        $this->postJson('/api/sales/'.$saleId.'/cancel')
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.pending_amount', '0.00')
            ->assertJsonPath('data.payments.0.status', 'cancelled');

        $this->assertSame('4.00', $product->fresh()->stock);

        $this->postJson('/api/sales/'.$saleId.'/payments', [
            'amount' => '10.00',
            'payment_method' => 'cash',
        ])->assertUnprocessable();

        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonPath('data.income_today.pos', '0.00');
    }

    public function test_inactive_product_cannot_be_sold(): void
    {
        $product = Product::query()->create([
            'name' => 'Descontinuado',
            'sku' => 'INACT-1',
            'sale_type' => 'piece',
            'inventory_unit' => 'unit',
            'sale_price' => 25,
            'cost_price' => 10,
            'stock' => 10,
            'minimum_stock' => 0,
            'portion_size' => 1,
            'is_active' => false,
        ]);

        $this->postJson('/api/sales', [
            'payment_method' => 'cash',
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ])->assertUnprocessable()->assertJsonValidationErrors('items');

        $this->assertDatabaseCount('sales', 0);
    }

    private function createProduct(int|float $stock, int|float $price): Product
    {
        static $index = 0;

        return Product::query()->create([
            'name' => 'POS Product '.++$index,
            'sku' => 'POS-CREDIT-'.$index,
            'sale_type' => 'piece',
            'inventory_unit' => 'unit',
            'sale_price' => $price,
            'cost_price' => 5,
            'stock' => $stock,
            'minimum_stock' => 0,
            'portion_size' => 1,
            'is_active' => true,
        ]);
    }
}
