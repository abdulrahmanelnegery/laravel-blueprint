# laravel-blueprint

How I structure a Laravel app: layering, domain modeling, testing, tooling.

![CI](https://github.com/abdulrahmanelnegery/laravel-blueprint/actions/workflows/ci.yml/badge.svg)

![Requests the API refuses, and which layer refuses them, from the e2e run](docs/screenshots/rejected.png)

**Docs:** [Architecture, data model and patterns](docs/ARCHITECTURE.md) ·
[Flows and diagrams](docs/FLOWS.md) · [User stories](docs/USER_STORIES.md)

This is a small, honest reference, not a product. The domain is deliberately
generic (invoicing: customers, invoices, invoice lines, a per year number
sequence). One feature, "create an invoice", is wired end to end through every
layer so the boundaries are visible in real code rather than described in prose.
Every body is small but real; nothing is a stub.

## The layers

### HTTP

Parses and shape checks the request, then gets out of the way. No business
rules, no Eloquent, no error handling. Domain exceptions are translated to a
consistent `422` payload centrally in `bootstrap/app.php`.

- `app/Http/Requests/StoreInvoiceRequest.php`: types, presence, structure only.
- `app/Http/Controllers/InvoiceController.php`: validate, build a DTO, call the
  action, return a resource.
- `app/Http/Resources/InvoiceResource.php`: the response shape.

The request deliberately does **not** enforce "at least one line", "amounts
positive" or "customer active". Those are business rules and live in the
application layer, where they can be tested without an HTTP request. Keeping
that split honest is the main thing this repo is trying to show.

### Application

The use case and its business rules. One write path, no framework types beyond
an injected event dispatcher and repository interfaces.

- `app/Actions/CreateInvoice.php`: lines non-empty, every amount positive,
  customer active, allocate a number, persist, raise a domain event.
- `app/DTO/`: `NewInvoice` / `NewInvoiceLine` in, `InvoiceSummary` /
  `InvoiceLineSummary` out. Nothing crosses a boundary as an anonymous array.

### Domain

Framework free. Value objects that enforce their own invariants, plus the
domain event.

- `app/Domain/Money.php`: integer minor units plus currency, immutable, never
  negative, arithmetic returns new instances, currency mismatch throws, and a
  result too large for an int throws `AmountTooLargeException` (422) instead of
  becoming a float.
- `app/Domain/InvoiceNumber.php`: a validated "INV-2026-0007" value.
- `app/Domain/Events/InvoiceCreated.php` with
  `app/Listeners/LogInvoiceCreated.php`: a side effect (an audit log line) hung
  off an event instead of wired into the action. Wiring is explicit in
  `app/Providers/EventServiceProvider.php`.
- `app/Exceptions/DomainException.php`: base for recoverable business errors
  (`CustomerInactiveException`, `CustomerNotFoundException`,
  `EmptyInvoiceException`, `NonPositiveAmountException`,
  `CurrencyMismatchException`, `AmountTooLargeException`). Programming errors
  throw SPL exceptions instead and are left to surface as `500`s.

### Infrastructure

Persistence and other outward facing details, behind interfaces the inner
layers own.

- `app/Repositories/InvoiceRepository.php` (interface) and
  `app/Repositories/Eloquent/EloquentInvoiceRepository.php` (implementation),
  bound in `app/Providers/RepositoryServiceProvider.php`. `nextNumber()` makes
  sure the year's counter row exists (`insertOrIgnore`), then takes a row lock
  while it increments `InvoiceNumberSequence`, so two first invoices of a year
  cannot collide.
- `app/Support/SlugGenerator.php`, `app/Support/MoneyFormatter.php`: small pure
  helpers with their own unit tests.
- `app/Rendering/`: a `MessageRenderer` interface with `PlainTextRenderer` and
  `MarkdownRenderer`, both consuming the `InvoiceSummary` DTO.

## Request flow

```
POST /api/invoices
  -> StoreInvoiceRequest        (shape validation)
  -> InvoiceController::store    (map to NewInvoice DTO)
  -> CreateInvoice              (business rules, Money math)
       -> CustomerRepository     (load + active check)
       -> InvoiceRepository::nextNumber   (locked sequence)
       -> InvoiceRepository::save         (transaction)
       -> event(InvoiceCreated) -> LogInvoiceCreated
  -> InvoiceResource            (201 response)
```

## Run

```sh
composer install
composer test
```

To call the API by hand on demo data:

```sh
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
php artisan migrate --seed   # Northwind Studio, Blue Harbor Cafe (active), Old Mill Bakery (inactive)
php artisan serve

curl -s localhost:8000/api/invoices -H 'Content-Type: application/json' -H 'Accept: application/json' \
  -d '{"customer_id":1,"currency":"USD","lines":[{"description":"Design work","quantity":2,"unit_amount_minor_units":5000}]}'
```

Other checks (also run in CI on PHP 8.4):

```sh
composer lint    # Pint, formatting
composer stan    # PHPStan / Larastan, level 8
composer check   # all three
```

Tests use an in memory SQLite database; no services to start.

## Tooling

- **Pint** (`pint.json`): Laravel preset plus `declare_strict_types` and ordered
  imports and class elements.
- **PHPStan + Larastan** (`phpstan.neon`): level 8, `app/`, `routes/`,
  `database/factories/` and `database/seeders/`. Level 8 is realistic here only because the codebase is
  small and clean; on a legacy codebase you would start lower and ratchet up.
- **CI** (`.github/workflows/ci.yml`): Pint, PHPStan, Pest on PHP 8.4, plus a
  job that renders every Mermaid diagram in the docs and fails on a broken one.
  CI copies `.env.example` to `.env` first, the way you would locally, and runs
  Pest with `--fail-on-warning`, so a PHP warning fails the build.
- **e2e** (`.github/workflows/e2e.yml`): boots the app with `php artisan serve`
  on a seeded SQLite database, calls the API for every outcome (11 checks,
  including the audit log) and takes the screenshots below from that run.
- **`hooks/pre-commit`**: the same three checks locally. Enable with
  `ln -sf ../../hooks/pre-commit .git/hooks/pre-commit` (see `hooks/README.md`).

## Layout

```
app/
  Actions/            CreateInvoice
  Domain/             Money, InvoiceNumber, Events/InvoiceCreated
  DTO/                NewInvoice, InvoiceSummary, ...
  Exceptions/         DomainException + Domain/*
  Http/               Requests, Controllers, Resources
  Listeners/          LogInvoiceCreated
  Models/             Customer, Invoice, InvoiceLine, InvoiceNumberSequence
  Providers/          EventServiceProvider, RepositoryServiceProvider
  Rendering/          MessageRenderer + PlainText / Markdown
  Repositories/       interfaces + Eloquent/*
  Support/            SlugGenerator, MoneyFormatter
tests/
  Unit/               Domain, Support, Rendering   (mirrors app/)
  Feature/Invoice/    CreateInvoiceTest
  Feature/            DatabaseSeederTest
docs/                 ARCHITECTURE, FLOWS, USER_STORIES, screenshots/
tools/screenshots/    the e2e script
```

## Screenshots

Taken by the e2e workflow from a real run against the app; the data is the
seeded demo customers.

| | |
|---|---|
| ![Two invoices created](docs/screenshots/created.png) | ![Refused requests](docs/screenshots/rejected.png) |
| Two invoices created: numbers, subtotal, upper-cased currency | Each refusal and its error code |
| ![Invoice subtotals](docs/screenshots/invoice-totals.png) | ![Audit log](docs/screenshots/audit-log.png) |
| Every invoice from the run, numbered with no gaps | One `invoice.created` log line per invoice |
