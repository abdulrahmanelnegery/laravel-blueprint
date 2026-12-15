<?php

declare(strict_types=1);

use App\Domain\Money;
use App\DTO\InvoiceLineSummary;
use App\DTO\InvoiceSummary;
use App\Rendering\PlainTextRenderer;
use App\Support\MoneyFormatter;

it('renders the same summary as plain text, one row per line', function (): void {
    $summary = new InvoiceSummary(
        number: 'INV-2026-0007',
        customerName: 'Acme Widgets',
        currency: 'USD',
        lines: [
            new InvoiceLineSummary('Design work', 2, Money::of(5000, 'USD'), Money::of(10000, 'USD')),
            new InvoiceLineSummary('Hosting', 1, Money::of(1500, 'USD'), Money::of(1500, 'USD')),
        ],
        total: Money::of(11500, 'USD'),
    );

    expect((new PlainTextRenderer(new MoneyFormatter))->render($summary))->toBe(implode("\n", [
        'Invoice INV-2026-0007',
        'Billed to: Acme Widgets',
        '',
        '2 x Design work @ $50.00 = $100.00',
        '1 x Hosting @ $15.00 = $15.00',
        '',
        'Total: $115.00',
    ]));
});
