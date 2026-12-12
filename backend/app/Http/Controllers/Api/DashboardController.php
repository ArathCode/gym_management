<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DashboardSummary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function __invoke(DashboardSummary $summary, Request $request): JsonResponse
    {
        return response()->json(['data' => $summary->get($request->user()->can('admin'))]);
    }
}
