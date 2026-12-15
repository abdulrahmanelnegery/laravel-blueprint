<?php

declare(strict_types=1);

use App\Models\Customer;

it('seeds the demo customers, one of them inactive', function (): void {
    $this->seed();

    expect(Customer::query()->count())->toBe(3)
        ->and(Customer::query()->where('is_active', false)->pluck('name')->all())
        ->toBe(['Old Mill Bakery']);
});
