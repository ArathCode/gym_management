<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\UserManagement;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class UserController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $values = $request->validate(['search' => ['nullable', 'string', 'max:255'], 'page' => ['nullable', 'integer', 'min:1']]);
        $users = User::query()->when($values['search'] ?? null, fn ($query, $search) => $query->where(fn ($query) => $query->where('name', 'like', '%'.$search.'%')->orWhere('email', 'like', '%'.$search.'%')))->orderBy('name')->paginate(15);

        return response()->json(['data' => $users->items(), 'meta' => ['current_page' => $users->currentPage(), 'per_page' => $users->perPage(), 'total' => $users->total(), 'last_page' => $users->lastPage()]]);
    }

    public function show(User $user): JsonResponse
    {
        return response()->json(['data' => $user]);
    }

    public function store(Request $request): JsonResponse
    {
        $values = $request->validate([
            'name' => ['required', 'string', 'max:255'], 'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'confirmed', Password::min(8)], 'role' => ['required', 'in:admin,worker'], 'is_active' => ['required', 'boolean'],
        ]);
        unset($values['password_confirmation']);

        return response()->json(['data' => User::query()->create($values), 'message' => 'Usuario creado.'], 201);
    }

    public function update(Request $request, User $user, UserManagement $management): JsonResponse
    {
        $values = $request->validate([
            'name' => ['required', 'string', 'max:255'], 'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user)],
            'password' => ['nullable', 'confirmed', Password::min(8)], 'role' => ['required', 'in:admin,worker'], 'is_active' => ['required', 'boolean'],
        ]);
        if (empty($values['password'])) {
            unset($values['password']);
        }

        return response()->json(['data' => $management->update($user, $request->user(), $values), 'message' => 'Usuario actualizado.']);
    }

    public function destroy(Request $request, User $user, UserManagement $management): JsonResponse
    {
        $management->update($user, $request->user(), ['is_active' => false]);

        return response()->json(['message' => 'Usuario desactivado.']);
    }
}
