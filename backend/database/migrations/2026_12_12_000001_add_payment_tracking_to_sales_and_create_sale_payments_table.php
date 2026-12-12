<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sales', function (Blueprint $table): void {
            $table->decimal('paid_amount', 12, 2)->default(0)->after('total');
            $table->decimal('pending_amount', 12, 2)->default(0)->after('paid_amount');
            $table->enum('payment_status', ['pending', 'partial', 'paid'])->default('paid')->after('payment_method');
            $table->index('payment_status');
        });

        // Backfill any existing completed sales as fully paid.
        DB::table('sales')
            ->where('status', 'completed')
            ->update([
                'paid_amount' => DB::raw('total'),
                'pending_amount' => 0,
                'payment_status' => 'paid',
            ]);

        Schema::create('sale_payments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('sale_id')->constrained('sales')->restrictOnDelete();
            $table->foreignId('member_id')->nullable()->constrained('members')->nullOnDelete();
            $table->decimal('amount', 12, 2)->default(0);
            $table->enum('payment_method', ['cash', 'card', 'transfer', 'other'])->default('cash');
            $table->string('reference')->nullable();
            $table->enum('status', ['partial', 'paid', 'cancelled'])->default('paid');
            $table->timestamp('paid_at')->nullable()->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sale_payments');

        Schema::table('sales', function (Blueprint $table): void {
            $table->dropIndex(['payment_status']);
            $table->dropColumn(['paid_amount', 'pending_amount', 'payment_status']);
        });
    }
};
