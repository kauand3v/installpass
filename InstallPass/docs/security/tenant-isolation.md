# Tenant Isolation and Security

Tenant isolation is a release blocker. Every tenant-owned query and background job must use a trusted organization context. Identity verification and active membership authorization must complete before a request reaches tenant-scoped business data.

## Request and tenant context

`registerTenantContext` installs a Fastify `onRequest` hook before route handlers. It exempts only the exact `GET /health` route. The hook verifies the bearer token, looks up the signed organization candidate in `organization_memberships`, and creates the principal and tenant context only for an active membership with a known role. Client-supplied organization headers are ignored.

The principal and tenant context are frozen objects tracked by private module-scoped `WeakSet`s. API handlers use `withTenantDatabase` (or `withTrustedTenantTransaction` when a pool is injected in tests); these helpers reject objects that were not minted by the verified middleware before opening a connection. The general-purpose database package does not export a tenant-data transaction function that accepts an arbitrary organization ID. Its separate membership lookup helper sets both tenant and subject context and is called only by the server-side membership repository; raw tenant-data transactions for direct RLS assertions are confined to test helpers. This is a boundary against accidental or unreviewed application use, not protection against arbitrary code execution inside the trusted Node.js process.

Tenant operations open a transaction and set `app.tenant_id` with parameterized, transaction-local `set_config(..., true)`. Commit and rollback both release the connection; PostgreSQL rolls transaction-local settings back on either path. Do not set tenant context at session scope or accept an organization ID from a request header, body, or query parameter.

## Access-token contract

The verifier implements only the explicit RFC 9068 JWT access-token profile. It permits RS256 and requires a signed protected-header `typ` of `at+jwt` or `application/at+jwt`; generic `JWT` and ID-token-like types are rejected before JWKS lookup. It validates issuer, API audience, `sub`, `exp`, `iat`, `jti`, `client_id`, a configured client allowlist, and a configured organization-claim mapping. Token age is limited to 15 minutes with five seconds of clock tolerance.

There is no selected identity provider and production authentication is not configured. The API remains closed for protected routes until all of these are explicitly set: `AUTH_TOKEN_PROFILE=rfc9068`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `AUTH_ALLOWED_CLIENT_IDS` (comma-separated), `AUTH_ORGANIZATION_CLAIM`, and `AUTHORIZATION_DATABASE_URL`. `org_id` is the claim used by current test fixtures, not an approved provider mapping. The owner must confirm the actual provider, its documented access-token contract, issuer, API audience, JWKS endpoint, client IDs, and organization claim before enabling authentication in a deployment.

The remote JWKS resolver uses explicit JOSE settings: five-second fetch timeout, five-minute cache age, and 30-second unknown-key cooldown. A successfully retrieved key set with no matching `kid`, an invalid signature, or invalid claims produces an authentication failure (401). A JWKS timeout, network/HTTP error, malformed key set, or ambiguous key configuration produces a provider-infrastructure failure (503). Public responses contain only stable error codes. Logs contain request correlation ID and a safe failure category, never bearer tokens, provider URLs, or underlying fetch details. A removed key may remain accepted from cache until that cache expires; the maximum token age remains an independent limit.

## Role/action authorization

Active membership establishes tenant eligibility; it does not grant every operation. `requireAuthorizationAction` checks a trusted principal/context pair and uses default-deny behavior. The proposed matrix in [ADR-006](../architecture/ADR-006-role-authorization.md) grants `read` to every known role; `create`, `update`, and `delete` to `owner` and `admin`; and `admin` only to `owner`. `member` and `viewer` are read-only. This policy is implemented as a proposal and must be approved by the product owner before write routes are introduced. No production business-data routes are registered.

## PostgreSQL boundary

`installpass_app` is the tenant-data runtime role. `installpass_auth` is a separate authorization login that may select only from `organization_memberships`. Its runtime check requires the exact role name, LOGIN, NOINHERIT, no elevation or role memberships, no public/application relation ownership, and no effective table/column/sequence writes or non-membership reads. It also rejects database CREATE/TEMP, schema CREATE, non-public schema usage, and executable functions in non-system schemas. Effective ACL functions account for PUBLIC and inherited privileges. A successful check is cached for at most 30 seconds; failed checks are not cached and can recover only after the restricted role is verified again.

Migration `0003_restrict_auth_role.sql` removes prior table and sequence grants from `installpass_auth`, restores only membership SELECT, and revokes PUBLIC execution of the lifecycle trigger function. Migration `0004_restrict_public_temp.sql` removes the database-wide TEMP grant from PUBLIC so the authorization login cannot inherit temporary-table access; this assumes a dedicated InstallPass database. Apply migrations through the separate privileged `MIGRATION_DATABASE_URL`. Local tests verify synthetic roles only; deployed production grants and credentials have not been inspected. RLS is defense in depth and does not authenticate a caller or authorize membership by itself.

Tenant tables enable and force RLS. `lifecycle_events` permits no UPDATE or DELETE, and temporal relationships enforce `valid_to IS NULL OR valid_to > valid_from`.

## Security tests and CI

`pnpm test:tenant` runs token, middleware, authorization, role-policy, and JOSE v6.3.1 JWKS unit tests, then real PostgreSQL 16 isolation tests. The database tests seed synthetic organizations through a setup owner connection but assert access through restricted `installpass_app` and `installpass_auth` roles. CI supplies a separate `installpass_test` PostgreSQL service; local runs use PostgreSQL Testcontainers. The test suite covers token purpose and claims, invalid signatures and expiration, JWKS rotation/cache/error/recovery, membership decisions, spoofed organization headers, action authorization, effective role grants, RLS reads and writes, transaction commit/rollback cleanup, lifecycle immutability, and temporal validity.

Do not use production customer data in development or test environments. A passing local or CI suite does not establish production readiness or validate an external identity provider.
