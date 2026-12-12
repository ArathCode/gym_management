<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;

class EnsureDesktopAdminCommand extends Command
{
    protected $signature = 'desktop:ensure-admin
        {--name= : Initial admin display name}
        {--email= : Initial admin email address}
        {--password= : Initial admin password}';

    protected $description = 'Create the initial local administrator account if no users exist yet';

    public function handle(): int
    {
        if (User::query()->exists()) {
            $this->info('Users already exist; skipping initial admin creation.');

            return self::SUCCESS;
        }

        $name = (string) ($this->option('name') ?: env('DESKTOP_ADMIN_NAME', 'Administrador'));
        $email = (string) ($this->option('email') ?: env('DESKTOP_ADMIN_EMAIL', 'admin@moicano.local'));
        $password = (string) ($this->option('password') ?: env('DESKTOP_ADMIN_PASSWORD', 'Admin1234!'));

        User::query()->create([
            'name' => $name,
            'email' => $email,
            'password' => $password,
            'role' => 'admin',
            'is_active' => true,
        ]);

        $this->info("Initial desktop admin created: {$email}");

        return self::SUCCESS;
    }
}
