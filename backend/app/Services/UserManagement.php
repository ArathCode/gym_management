<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class UserManagement
{
    public function update(User $target, User $actor, array $values): User
    {
        return DB::transaction(function () use ($target, $actor, $values): User {
            $admins = User::query()->where('role', 'admin')->where('is_active', true)->orderBy('id')->lockForUpdate()->get();
            $target = User::query()->lockForUpdate()->findOrFail($target->id);
            $losesAccess = ($values['role'] ?? $target->role) !== 'admin' || ! ($values['is_active'] ?? $target->is_active);
            if ($target->id === $actor->id && $losesAccess) {
                throw ValidationException::withMessages(['role' => 'No puedes quitarte el acceso de administrador.']);
            }
            if ($target->role === 'admin' && $target->is_active && $losesAccess && $admins->count() <= 1) {
                throw ValidationException::withMessages(['role' => 'Debe quedar al menos un administrador activo.']);
            }
            $revokeTokens = isset($values['password']) || ($values['role'] ?? $target->role) !== $target->role || ! ($values['is_active'] ?? $target->is_active);
            $target->update($values);
            if ($revokeTokens) {
                $target->tokens()->delete();
            }

            return $target;
        });
    }
}
