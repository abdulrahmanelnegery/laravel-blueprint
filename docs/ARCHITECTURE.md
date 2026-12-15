# Architecture

laravel-blueprint is one use case, "create an invoice", wired through four
layers. Each layer depends only on the layer inside it, and the inner layers
own the interfaces the outer ones implement.

## Layers and who calls whom

```mermaid
flowchart LR
    subgraph HTTP["HTTP layer"]
        R[StoreInvoiceRequest<br/>shape validation]
        C[InvoiceController<br/>maps to a DTO]
        RES[InvoiceResource<br/>response shape]
        EH[bootstrap/app.php<br/>DomainException to 422]
    end
    subgraph APP["Application layer"]
        A[CreateInvoice<br/>business rules]
        DTO[NewInvoice / NewInvoiceLine]
    end
    subgraph DOM["Domain layer (framework free)"]
        M[Money]
        N[InvoiceNumber]
        EV[InvoiceCreated event]
        DE[DomainException + 6 subclasses]
    end
    subgraph INFRA["Infrastructure"]
        IR[(InvoiceRepository)]
        CR[(CustomerRepository)]
        EIR[EloquentInvoiceRepository]
        ECR[EloquentCustomerRepository]
        L[LogInvoiceCreated listener]
        RN[MessageRenderer<br/>PlainText / Markdown]
    end
    R --> C --> DTO --> A
    A --> M
    A --> IR
    A --> CR
    A -- dispatch --> EV
    EV -. listened by .-> L
    IR -. bound to .-> EIR
    CR -. bound to .-> ECR
    EIR --> N
    A -- throws --> DE
    DE -.-> EH
    A --> RES
```

The dotted arrows are runtime wiring done in a service provider, not code
dependencies: `RepositoryServiceProvider` binds each interface to its Eloquent
class, and `EventServiceProvider` lists the listener for `InvoiceCreated`.

| Folder | Layer | Depends on | Holds |
|---|---|---|---|
| `app/Http/` | HTTP | Application | request validation, controller, resource |
| `app/Actions/`, `app/DTO/` | Application | Domain, repository interfaces | the use case and the data that crosses its boundary |
| `app/Domain/`, `app/Exceptions/` | Domain | nothing from Laravel | value objects, the domain event, business errors |
| `app/Repositories/`, `app/Listeners/`, `app/Rendering/`, `app/Support/` | Infrastructure | Domain, Eloquent | persistence, side effects, output formats, helpers |
| `app/Providers/` | Wiring | everything | interface bindings and event wiring |

`app/Rendering/` is not called by any endpoint today; it is covered by unit
tests and shows how a second output format plugs in behind one interface.

## Data model

```mermaid
erDiagram
    customers ||--o{ invoices : "is billed on"
    invoices ||--|{ invoice_lines : "has"
    customers {
        bigint id PK
        string name
        string email UK
        boolean is_active
    }
    invoices {
        bigint id PK
        bigint customer_id FK "restrict on delete"
        string number UK "INV-2026-0007"
        char currency "ISO 4217, 3 letters"
        bigint subtotal_minor_units "unsigned"
        string status "draft"
        timestamp issued_at
    }
    invoice_lines {
        bigint id PK
        bigint invoice_id FK "restrict on delete"
        string description
        int quantity "unsigned"
        bigint unit_amount_minor_units "unsigned"
        char currency
    }
    invoice_number_sequences {
        bigint id PK
        string prefix "unique with year"
        smallint year
        int last_sequence
    }
```

`invoice_number_sequences` has no foreign key: it is a counter per
`(prefix, year)`, read and incremented under a row lock.

## Design patterns used, and why each one is here

| Pattern | Where | Why here |
|---|---|---|
| Command / Action | `Actions/CreateInvoice` (invokable) | one write path that holds the business rules, testable without HTTP |
| Data Transfer Object | `DTO/NewInvoice`, `NewInvoiceLine`, `InvoiceSummary` | nothing crosses a layer as an anonymous array |
| Value Object | `Domain/Money`, `Domain/InvoiceNumber` | invariants (never negative, same currency, well formed number) checked once, on construction |
| Repository | `Repositories/*Repository` + `Eloquent/*` | the action depends on an interface; persistence can change without touching it |
| Observer (domain event) | `InvoiceCreated` + `LogInvoiceCreated` | side effects hang off an event instead of growing the action |
| Strategy | `Rendering/MessageRenderer` with `PlainTextRenderer`, `MarkdownRenderer` | output format chosen by which implementation you inject |
| Static factory | `Money::of`, `InvoiceNumber::fromParts`, `InvoiceSummary::fromModel` | private constructors, so every instance went through validation |
| Dependency Injection | constructor injection everywhere, bindings in providers | the inner layers never reach for the container themselves |

## SOLID, concretely

- **Single responsibility**: the request checks shape, the action checks rules,
  the repository persists, the listener logs. Each file has one reason to change.
- **Open/closed**: a new side effect is a new listener; a new output format is a
  new `MessageRenderer`. Neither edits `CreateInvoice`.
- **Liskov**: both renderers take the same `InvoiceSummary` and return a string,
  so tests and callers can swap them.
- **Interface segregation**: `CustomerRepository` has only `find()`;
  `InvoiceRepository` has three (`nextNumber`, `save`, `findByNumber`).
- **Dependency inversion**: `CreateInvoice` depends on the two repository
  interfaces and Laravel's `Dispatcher` contract, never on Eloquent classes.

## Errors

| Thrown | Where | HTTP | `error.code` |
|---|---|---|---|
| validation failure | `StoreInvoiceRequest` | 422 | (Laravel `errors` object per field) |
| `EmptyInvoiceException` | `CreateInvoice` | 422 | `invoice_empty` |
| `NonPositiveAmountException` | `CreateInvoice` | 422 | `line_amount_not_positive` |
| `CustomerNotFoundException` | `CreateInvoice` | 422 | `customer_not_found` |
| `CustomerInactiveException` | `CreateInvoice` | 422 | `customer_inactive` |
| `CurrencyMismatchException` | `Money::add` | 422 | `currency_mismatch` |
| `AmountTooLargeException` | `Money::add`, `Money::multiply` | 422 | `amount_too_large` |
| `InvalidArgumentException` | `Money::of`, `InvoiceNumber` | 500 | a programming error, not mapped on purpose |

`CustomerNotFoundException` is the action's own guard. Through HTTP the
`exists:customers,id` rule answers first, so the API returns a field error.

## Known limits

- No authentication or authorisation; the endpoint is open, as a reference.
- An invoice number is taken in its own transaction before the invoice is
  saved, so a failure while saving leaves a gap in the sequence.
- Money assumes two decimal places when shown (`toDecimal`, `MoneyFormatter`);
  currencies with 0 or 3 decimals would display wrong. Storage is in minor units
  and is not affected.
- The renderers are not exposed over HTTP.
