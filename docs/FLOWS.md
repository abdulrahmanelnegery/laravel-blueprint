# Flows

## Create an invoice (the happy path)

```mermaid
sequenceDiagram
    autonumber
    participant Client
    participant Req as StoreInvoiceRequest
    participant Ctl as InvoiceController
    participant Act as CreateInvoice
    participant Cus as CustomerRepository
    participant Inv as InvoiceRepository
    participant DB as Database
    participant Ev as Dispatcher
    participant Log as LogInvoiceCreated
    Client->>Req: POST /api/invoices (JSON)
    Req->>Req: types, presence, customer exists
    Req->>Ctl: validated array
    Ctl->>Act: NewInvoice DTO
    Act->>Act: at least one line
    Act->>Cus: find(customer_id)
    Cus-->>Act: Customer (active)
    loop each line
        Act->>Act: amount > 0, Money.of x quantity, add to subtotal
    end
    Act->>Inv: nextNumber("INV", year)
    Inv->>DB: insertOrIgnore counter row, then SELECT ... FOR UPDATE, +1
    Inv-->>Act: InvoiceNumber INV-2026-0001
    Act->>Inv: save(invoice with lines)
    Inv->>DB: one transaction: invoice row, line rows
    Act->>Ev: dispatch(InvoiceCreated)
    Ev->>Log: handle(event)
    Log->>Log: log info "invoice.created"
    Act-->>Ctl: Invoice
    Ctl-->>Client: 201 InvoiceResource
```

## Which layer refuses what

```mermaid
flowchart TD
    A[POST /api/invoices] --> B{StoreInvoiceRequest:<br/>shape valid?}
    B -- no --> E1[422 errors per field]
    B -- yes --> C{lines empty?}
    C -- yes --> E2[422 invoice_empty]
    C -- no --> D{customer found<br/>and active?}
    D -- not found --> E3[422 customer_not_found]
    D -- inactive --> E4[422 customer_inactive]
    D -- yes --> F{every amount > 0?}
    F -- no --> E5[422 line_amount_not_positive]
    F -- yes --> G{subtotal fits<br/>in 64 bits?}
    G -- no --> E6[422 amount_too_large]
    G -- yes --> H[take next number]
    H --> I[save invoice and lines]
    I --> J[dispatch InvoiceCreated]
    J --> K[201 Created]
```

Every check before "take next number" runs without writing anything, which is
why a refused request never uses up an invoice number.

## Two first invoices of a year at the same time

Before this change, both requests could find no counter row, both insert one,
and the second failed on the `(prefix, year)` unique index with a `500`. Now the
row is created with `insertOrIgnore` first, so both requests lock the same row
and take turns.

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant DB as invoice_number_sequences
    A->>DB: insertOrIgnore (INV, 2027, 0)
    B->>DB: insertOrIgnore (INV, 2027, 0) - ignored, row exists
    A->>DB: SELECT ... FOR UPDATE (gets the lock)
    B->>DB: SELECT ... FOR UPDATE (waits)
    A->>DB: last_sequence = 1, COMMIT
    DB-->>B: lock released, reads last_sequence 1
    B->>DB: last_sequence = 2, COMMIT
    Note over A,B: A gets INV-2027-0001, B gets INV-2027-0002
```

The race needs a database with row locks (MySQL, PostgreSQL). The test suite
runs on SQLite, which locks the whole file, so the race itself is not
reproduced in a test; the tests check that an existing counter is continued.

## What a run looks like

The [e2e workflow](../.github/workflows/e2e.yml) starts the app with
`php artisan serve` on a seeded SQLite database and calls the API. Every image
below comes from that run.

![Invoice subtotals from the e2e run](screenshots/invoice-totals.png)

![Audit log lines from the e2e run](screenshots/audit-log.png)
