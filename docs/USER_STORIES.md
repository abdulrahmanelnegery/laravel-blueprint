# User stories

The users are an API client (a billing screen, another service) and the person
who runs the app. Each story lists what has to be true and the test that proves
it. Test files: `tests/Feature/Invoice/CreateInvoiceTest.php` (F),
`tests/Feature/DatabaseSeederTest.php` (S), `tests/Unit/...` (U).

## US-1 Create an invoice

As an API client, I want to send a customer and a list of lines and get back a
numbered draft invoice, so that I can bill the customer.

- `POST /api/invoices` with an active customer and at least one line answers
  `201` with `number`, `currency`, `status: draft`, `subtotal_minor_units`, the
  customer and the lines. (F: creates an invoice and returns 201)
- The subtotal is the sum of `quantity x unit_amount_minor_units`, in integer
  minor units. (F, U: MoneyTest)
- The currency is stored upper-case whatever case was sent. (U: MoneyTest)

## US-2 Gap-free numbers per year

As the business, I want invoice numbers to run `INV-<year>-0001`, `0002`, ...
without gaps from refused requests, so that the numbering is easy to audit.

- Two invoices in the same year get consecutive numbers. (F: allocates sequential numbers)
- An existing counter for the year is continued, not restarted. (F: continues an existing yearly counter)
- A refused request never takes a number, because every rule is checked before
  `nextNumber()` is called. (e2e: 8 invoices numbered 0001..0008 around 5 refused requests)
- The first invoice of a new year creates its counter row safely even when two
  requests arrive together (`insertOrIgnore`, then a row lock).

## US-3 Clear errors for business rules

As an API client, I want a stable error code when my request breaks a business
rule, so that my screen can show the right message.

- No lines: `422 invoice_empty`. (F)
- A line amount of 0 or less: `422 line_amount_not_positive`. (F)
- An inactive customer: `422 customer_inactive`. (F)
- A total that does not fit in 64 bits: `422 amount_too_large`, not a `500`,
  and nothing is saved. (F, U: MoneyTest)
- Every business error has the same body:
  `{"error": {"code", "message", "context"}}`.

## US-4 Field errors for a malformed request

As an API client, I want malformed requests refused per field before any rule
runs, so that I can fix the form.

- A currency that is not 3 letters, an unknown `customer_id`, a missing line
  field: `422` with Laravel's `errors` object. (F: rejects a malformed payload)

## US-5 Audit line per invoice

As the person running the app, I want a log line each time an invoice is
created, so that I can trace what was issued.

- `InvoiceCreated` is dispatched after the invoice is saved, and
  `LogInvoiceCreated` writes `invoice.created` with the id, number, total and
  currency. (F: dispatches InvoiceCreated; e2e: one log line per created invoice)

## US-6 Demo data for a local run

As a developer, I want `php artisan migrate --seed` to give me customers to try
every rule with, so that I can run the API by hand.

- The seeder creates Northwind Studio and Blue Harbor Cafe (active) and Old Mill
  Bakery (inactive). (S)

## US-7 Render an invoice summary

As a developer, I want the same invoice summary as plain text or Markdown,
so that a notification can pick its format.

- `MarkdownRenderer` and `PlainTextRenderer` render the same `InvoiceSummary`.
  (U: MarkdownRendererTest, PlainTextRendererTest). Not exposed over HTTP yet.
