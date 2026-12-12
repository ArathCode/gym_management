<?php

namespace Tests\Feature;

use App\Models\MembershipPlan;
use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class UserPermissionsApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_worker_cannot_use_restricted_endpoints_and_dashboard_omits_sensitive_data(): void
    {
        $worker = User::factory()->create(['role' => 'worker']);
        $this->withToken($worker->createToken('test')->plainTextToken);
        foreach (['/api/users', '/api/products', '/api/inventory/movements', '/api/reports/inventory'] as $url) {
            $this->getJson($url)->assertForbidden();
        }
        $plan = MembershipPlan::query()->create(['name' => 'Monthly', 'duration_days' => 30, 'price' => '500.00']);
        $sale = Sale::query()->create(['status' => 'completed', 'sold_at' => now()]);
        $this->putJson('/api/membership-plans/'.$plan->id, [])->assertForbidden();
        $this->postJson('/api/sales/'.$sale->id.'/cancel')->assertForbidden();
        $dashboard = $this->getJson('/api/dashboard')->assertOk()->json('data');
        foreach (['income_today', 'income_yesterday', 'income_change_percent', 'low_stock_count', 'low_stock_products'] as $key) {
            $this->assertArrayNotHasKey($key, $dashboard);
        }
        $this->getJson('/api/members')->assertOk();
        $this->getJson('/api/membership-plans')->assertOk();
        $this->getJson('/api/sales')->assertOk();
        Product::query()->create(['name' => 'Water', 'sku' => 'WATER', 'stock' => '5.00', 'sale_price' => '20.00', 'cost_price' => '10.00']);
        $products = $this->getJson('/api/pos/products')->assertOk()->json('data');
        $this->assertSame('Water', $products[0]['name']);
        $this->assertArrayNotHasKey('cost_price', $products[0]);
    }

    public function test_admin_manages_users_and_deactivation_revokes_tokens(): void
    {
        $admin = User::factory()->create();
        $this->withToken($admin->createToken('test')->plainTextToken);
        $created = $this->postJson('/api/users', ['name' => 'Worker', 'email' => 'worker@example.test', 'password' => 'securepass', 'password_confirmation' => 'securepass', 'role' => 'worker', 'is_active' => true])->assertCreated()->json('data');
        $this->assertArrayNotHasKey('password', $created);
        $worker = User::findOrFail($created['id']);
        $this->assertTrue(Hash::check('securepass', $worker->password));
        $worker->createToken('work');
        $this->putJson('/api/users/'.$worker->id, ['name' => 'New name', 'email' => $worker->email, 'role' => 'admin', 'is_active' => true])->assertOk()->assertJsonPath('data.role', 'admin');
        $this->assertSame(0, $worker->tokens()->count());
        $this->deleteJson('/api/users/'.$worker->id)->assertOk();
        $this->assertFalse($worker->fresh()->is_active);
        $this->assertDatabaseHas('users', ['id' => $worker->id]);
        $this->deleteJson('/api/users/'.$admin->id)->assertUnprocessable();
        $this->postJson('/api/login', ['email' => $worker->email, 'password' => 'securepass'])->assertUnprocessable();
    }

    public function test_disabled_user_tokens_and_invalid_roles_are_rejected(): void
    {
        $admin = User::factory()->create();
        $this->withToken($admin->createToken('test')->plainTextToken);
        $this->postJson('/api/users', ['name' => 'User', 'email' => 'user@example.test', 'password' => 'securepass', 'password_confirmation' => 'securepass', 'role' => 'superadmin', 'is_active' => true])->assertUnprocessable();
        $this->putJson('/api/users/'.$admin->id, ['name' => $admin->name, 'email' => $admin->email, 'role' => 'worker', 'is_active' => true])->assertUnprocessable();
        $disabled = User::factory()->create(['role' => 'worker', 'is_active' => false]);
        Auth::forgetGuards();
        $this->withToken($disabled->createToken('test')->plainTextToken)->getJson('/api/dashboard')->assertUnauthorized();
    }
}
