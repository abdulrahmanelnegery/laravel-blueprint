<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Customer;
use Illuminate\Database\Seeder;

/**
 * Demo data for a local run: two active customers and one inactive one,
 * so every business rule in CreateInvoice can be tried by hand. Fixed
 * names and example.com addresses keep runs repeatable.
 */
final class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        Customer::factory()->create(['name' => 'Northwind Studio', 'email' => 'billing@northwind.example.com']);
        Customer::factory()->create(['name' => 'Blue Harbor Cafe', 'email' => 'accounts@blueharbor.example.com']);
        Customer::factory()->inactive()->create(['name' => 'Old Mill Bakery', 'email' => 'hello@oldmill.example.com']);
    }
}
