<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\Process\Process;
use Tests\TestCase;

class DesktopBootstrapTest extends TestCase
{
    use RefreshDatabase;

    public function test_ensure_desktop_admin_creates_initial_admin_once(): void
    {
        $this->assertSame(0, User::query()->count());

        $this->artisan('desktop:ensure-admin', [
            '--name' => 'Admin Local',
            '--email' => 'admin@moicano.local',
            '--password' => 'Admin1234!',
        ])->assertSuccessful();

        $admin = User::query()->where('email', 'admin@moicano.local')->firstOrFail();
        $this->assertSame('Admin Local', $admin->name);
        $this->assertSame('admin', $admin->role);
        $this->assertTrue($admin->is_active);
        $this->assertTrue(Hash::check('Admin1234!', $admin->password));

        // Running again must remain idempotent and not create a second user.
        $this->artisan('desktop:ensure-admin', [
            '--name' => 'Second Admin',
            '--email' => 'second@moicano.local',
            '--password' => 'Other1234!',
        ])->assertSuccessful();

        $this->assertSame(1, User::query()->count());
        $this->assertDatabaseMissing('users', ['email' => 'second@moicano.local']);

        $this->postJson('/api/login', [
            'email' => 'admin@moicano.local',
            'password' => 'Admin1234!',
        ])
            ->assertOk()
            ->assertJsonPath('data.user.role', 'admin');
    }

    public function test_admin_user_seeder_creates_active_admin_and_can_login(): void
    {
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->seed(\Database\Seeders\AdminUserSeeder::class);

        $this->assertSame(1, User::query()->where('email', 'admin@moicano.local')->count());

        $this->postJson('/api/login', [
            'email' => 'admin@moicano.local',
            'password' => 'Admin1234!',
        ])
            ->assertOk()
            ->assertJsonPath('data.user.role', 'admin')
            ->assertJsonPath('data.user.is_active', true);
    }

    public function test_app_storage_env_overrides_storage_path(): void
    {
        $customStorage = sys_get_temp_dir().DIRECTORY_SEPARATOR.'gym-desktop-storage-'.uniqid('', true);
        mkdir($customStorage, 0777, true);

        try {
            $process = new Process(
                [PHP_BINARY, '-r', 'require "vendor/autoload.php"; $app = require "bootstrap/app.php"; echo $app->storagePath();'],
                base_path(),
                ['APP_STORAGE' => $customStorage],
            );
            $process->mustRun();

            $this->assertSame($customStorage, trim($process->getOutput()));
        } finally {
            @rmdir($customStorage);
        }
    }

    public function test_windows_drive_letter_cache_paths_are_treated_as_absolute(): void
    {
        $winPackages = 'C:\\Users\\Gym\\AppData\\Roaming\\Moicano\\data\\cache\\packages.php';
        $winServices = 'd:\\GymData\\cache\\services.php';

        $process = new Process(
            [
                PHP_BINARY,
                '-r',
                'require "vendor/autoload.php"; $app = require "bootstrap/app.php"; echo json_encode(["packages" => $app->getCachedPackagesPath(), "services" => $app->getCachedServicesPath()]);',
            ],
            base_path(),
            [
                'APP_PACKAGES_CACHE' => $winPackages,
                'APP_SERVICES_CACHE' => $winServices,
            ],
        );
        $process->mustRun();

        $paths = json_decode(trim($process->getOutput()), true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame($winPackages, $paths['packages']);
        $this->assertSame($winServices, $paths['services']);
    }
}
