# ADR-004: Transactional outbox for events and jobs

**Status:** Proposto

## Contexto

Lifecycle changes may need durable `lifecycle_events` and asynchronous jobs. Writing to PostgreSQL and publishing to a separate worker or broker independently can leave one side committed and the other missing after a failure.

## Decisão

Record lifecycle events and pending jobs in a transactional outbox in the same database transaction as the domain change. A dispatcher processes pending rows and retries delivery. Lifecycle event records are append-only and never updated or deleted; delivery bookkeeping belongs in separate mutable outbox state.

## Consequências

Domain changes and the intent to publish commit atomically. Delivery is asynchronous and may be at least once, so consumers must be idempotent. Dispatch, retry, retention, and outbox monitoring need explicit operational handling.
