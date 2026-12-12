<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

class AdminUserSeeder extends Seeder
{
    public function run(): void
    {
        $name = (string) env('ADMIN_NAME', env('DESKTOP_ADMIN_NAME', 'Administrador'));
        $email = (string) env('ADMIN_EMAIL', env('DESKTOP_ADMIN_EMAIL', 'admin@moicano.local'));
        $password = (string) env('ADMIN_PASSWORD', env('DESKTOP_ADMIN_PASSWORD', 'Admin1234!'));

        User::query()->updateOrCreate(
            ['email' => $email],
            [
                'name' => $name,
                'password' => $password,
                'role' => 'admin',
                'is_active' => true,
                'email_verified_at' => now(),
            ],
        );
    }
}
