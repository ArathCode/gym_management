<?php

namespace Tests\Feature;

use App\Models\Member;
use App\Models\Membership;
use App\Models\MembershipPlan;
use App\Models\Product;
use App\Models\User;
use App\Models\Visit;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CashCutReportApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_daily_cash_cut_separates_memberships_pos_methods_product_costs_and_credit(): void
    {
        $this->travelTo(now()->setDate(2026, 12, 11)->setTime(18, 0));

        $admin = User::factory()->create(['name' => 'Admin Caja', 'role' => 'admin', 'is_active' => true]);
        $token = $admin->createToken('test')->plainTextToken;
        $this->withToken($token);

        $member = Member::query()->create([
            'public_code' => 'M-CUT01',
            'barcode_value' => 'MBRCUTCUT0001',
            'first_name' => 'Ana',
            'last_name' => 'Lopez',
            'status' => 'active',
        ]);
        $plan = MembershipPlan::query()->create([
            'name' => 'Mensualidad Box',
            'duration_days' => 30,
            'price' => '500.00',
            'is_active' => true,
        ]);
        $membership = Membership::query()->create([
            'member_id' => $member->id,
            'membership_plan_id' => $plan->id,
            'start_date' => '2026-12-11',
            'end_date' => '2027-01-10',
            'status' => 'active',
            'total_amount' => '500.00',
            'paid_amount' => '0.00',
            'pending_amount' => '500.00',
        ]);

        // Membership payment today: $500 cash.
        $this->postJson('/api/memberships/'.$membership->id.'/payments', [
            'amount' => '500.00',
            'payment_method' => 'cash',
            'reference' => 'MEM-01',
        ])->assertCreated();

        $water = Product::query()->create([
            'name' => 'Agua 1L',
            'sku' => 'AGUA1L',
            'sale_type' => 'piece',
            'inventory_unit' => 'unit',
            'sale_price' => '25.00',
            'cost_price' => '10.00',
            'stock' => '20.00',
            'minimum_stock' => '2.00',
            'portion_size' => '1.00',
            'is_active' => true,
        ]);
        $whey = Product::query()->create([
            'name' => 'Proteína Scoop',
            'sku' => 'WHEYSC',
            'sale_type' => 'scoop',
            'inventory_unit' => 'gram',
            'sale_price' => '40.00',
            'cost_price' => '18.50',
            'stock' => '2000.00',
            'minimum_stock' => '100.00',
            'portion_size' => '30.00',
            'is_active' => true,
        ]);

        // Full POS sale today: 2 waters = $50 (cost $20, profit $30), paid by card.
        $this->postJson('/api/sales', [
            'payment_method' => 'card',
            'items' => [['product_id' => $water->id, 'quantity' => 2]],
        ])->assertCreated();

        // Partial POS sale today: 2 scoops = $80 (cost $37, profit $43), paid $30 cash, $50 pending.
        $this->postJson('/api/sales', [
            'member_id' => $member->id,
            'payment_method' => 'cash',
            'paid_amount' => '30.00',
            'items' => [['product_id' => $whey->id, 'quantity' => 2]],
        ])->assertCreated();

        // Mutate product cost afterwards to verify historical unit_cost snapshot is respected.
        $water->update(['cost_price' => '99.00']);

        Visit::query()->create([
            'member_id' => $member->id,
            'membership_id' => $membership->id,
            'checked_in_at' => now(),
            'access_status' => 'granted',
        ]);

        $response = $this->getJson('/api/reports/cash-cut?date=2026-12-11')->assertOk();

        $response
            ->assertJsonPath('data.date', '2026-12-11')
            ->assertJsonPath('data.generated_by', 'Admin Caja')
            ->assertJsonPath('data.include_costs', true)
            ->assertJsonPath('data.summary.memberships_count', 1)
            ->assertJsonPath('data.summary.memberships_total', '500.00')
            ->assertJsonPath('data.summary.pos_payments_count', 2)
            ->assertJsonPath('data.summary.pos_collected_total', '80.00')
            ->assertJsonPath('data.summary.cash_in_total', '580.00')
            ->assertJsonPath('data.summary.sales_count', 2)
            ->assertJsonPath('data.summary.sales_billed_total', '130.00')
            ->assertJsonPath('data.summary.sales_pending_today', '50.00')
            ->assertJsonPath('data.summary.products_cost_total', '57.00')
            ->assertJsonPath('data.summary.products_gross_profit', '73.00')
            ->assertJsonPath('data.summary.visits_count', 1)
            ->assertJsonPath('data.by_method.0.payment_method', 'cash')
            ->assertJsonPath('data.by_method.0.memberships_total', '500.00')
            ->assertJsonPath('data.by_method.0.pos_total', '30.00')
            ->assertJsonPath('data.by_method.0.total', '530.00')
            ->assertJsonPath('data.by_method.1.payment_method', 'card')
            ->assertJsonPath('data.by_method.1.pos_total', '50.00')
            ->assertJsonPath('data.by_method.1.total', '50.00')
            ->assertJsonPath('data.products_sold.0.name', 'Agua 1L')
            ->assertJsonPath('data.products_sold.0.unit_cost', '10.00')
            ->assertJsonPath('data.products_sold.0.cost_total', '20.00')
            ->assertJsonPath('data.products_sold.0.profit', '30.00')
            ->assertJsonPath('data.products_sold.1.name', 'Proteína Scoop')
            ->assertJsonPath('data.products_sold.1.unit_cost', '18.50')
            ->assertJsonPath('data.products_sold.1.cost_total', '37.00')
            ->assertJsonPath('data.products_sold.1.profit', '43.00')
            ->assertJsonCount(1, 'data.pending_sales');
    }

    public function test_worker_cash_cut_omits_product_costs(): void
    {
        $worker = User::factory()->create(['role' => 'worker', 'is_active' => true]);
        $this->withToken($worker->createToken('test')->plainTextToken);

        $response = $this->getJson('/api/reports/cash-cut')->assertOk();
        $response->assertJsonPath('data.include_costs', false);
        $this->assertArrayNotHasKey('products_cost_total', $response->json('data.summary'));
    }
}
