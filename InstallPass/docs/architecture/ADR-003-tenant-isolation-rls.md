# ADR-003: Tenant isolation with RLS and application authorization

**Status:** Proposto

## Contexto

InstallPass is a multi-tenant SaaS handling customer infrastructure records. A missed tenant filter can expose data across organizations. Database row-level security (RLS) is useful defense in depth, but by itself does not validate the caller's identity, role, or intended action.

## Decisão

Apply tenant context to every tenant-scoped query and use PostgreSQL RLS policies as a database backstop. Enforce authentication and application-level authorization for each operation as well. HTTP handlers must pass through tenant middleware before accessing persistence.

## Consequências

Tenant isolation has checks in both application and database layers. Connection and transaction handling must reliably set and clear tenant context; tests must cover pooled connections and cross-tenant access. RLS alone is not a guarantee of authorization or safe access.
