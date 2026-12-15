<?php

declare(strict_types=1);

namespace App\Exceptions\Domain;

use App\Exceptions\DomainException;

/**
 * An amount, or a total built from amounts, does not fit in a 64 bit
 * integer of minor units. Raised by Money instead of letting PHP turn
 * the result into a float.
 */
final class AmountTooLargeException extends DomainException
{
    public function __construct(public readonly string $currency)
    {
        parent::__construct("The {$currency} amount is too large to store.");
    }

    public function errorCode(): string
    {
        return 'amount_too_large';
    }

    public function context(): array
    {
        return ['currency' => $this->currency];
    }
}
