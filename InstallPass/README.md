# InstallPass

InstallPass is an **Installation Passport & Infrastructure Intelligence** platform for equipment installed at customer locations. It is a B2B SaaS passport core that connects system and asset identity, evidence, lifecycle history, and relationships with operational workflows.

> **Status: Early Development / Security Foundation.** This repository is not production-ready and must not be used with production customer data.

## Product boundary

InstallPass is the durable, versioned passport for installed systems and assets, with connected operations built around that record. It is not a CRM and not a generic field-service-management product. Customer, site, scheduling, work-order, and maintenance concepts support the passport and its lifecycle; they are not the product's identity core.

## What is implemented

- A pnpm TypeScript monorepo with strict compiler settings.
- `apps/api`: Fastify API and a tenant/authentication foundation. The only registered runtime endpoint is `GET /health`.
- `apps/web`: Next.js 14 App Router placeholder on port 3001.
- `packages/core`: bootstrap domain package exporting `VERSION = "0.0.0"` with a trivial unit test.
- `packages/db`: PostgreSQL pool and transaction helpers, plus SQL migrations for tenant security, organization memberships, and authorization-role privileges.
- API security foundation: RFC 9068 access-token verification through remote JWKS, active organization-membership lookup, trusted tenant context, transaction-local PostgreSQL context, and default-deny action authorization.
- Local infrastructure: PostgreSQL 16 and MinIO through Docker Compose.
- Unit and PostgreSQL 16 tenant-isolation tests. PostgreSQL isolation is not considered locally validated unless the database integration suite actually runs to completion.

Business modules present in the original scaffold are placeholders and are not registered as production API routes. There is no passport, asset, customer, document, or evidence CRUD API yet. Test-only tenant routes exist only in the test harness.

## Architecture

The repository is a modular monolith. API modules are kept in one Fastify process; PostgreSQL is the source of record, with MinIO as the planned S3-compatible evidence store.

```text
apps/api/                 Fastify API, auth, tenancy, database access
apps/web/                 Next.js 14 placeholder
packages/core/            shared domain package
packages/db/              PostgreSQL pool and numbered migrations
infra/docker-compose.yml  PostgreSQL 16 and MinIO
infra/postgres/init.sql   local database roles and grants
tests/tenant/             tenant and PostgreSQL security tests
docs/                     architecture, domain, security, and roadmap
```

The auth and tenant modules are security infrastructure, not business endpoints. `registerTenantContext` installs the Fastify `onRequest` hook before routes; only the exact `GET /health` route is exempt. No runtime handler currently reads tenant data.

## Authentication and organization authorization

The API does not issue tokens or manage users. Its verifier accepts only the explicitly configured RFC 9068 JWT access-token profile. It requires an RS256 signature from the configured remote JWKS, an access-token `typ` of `at+jwt` or `application/at+jwt`, matching issuer and API audience, and the `sub`, `exp`, `iat`, `jti`, `client_id`, and configured organization-claim values. The maximum token age is 15 minutes with five seconds of clock tolerance. `client_id` must be on the configured allowlist.

JWKS retrieval is HTTPS-only and uses a five-second timeout, five-minute cache age, and 30-second unknown-key cooldown. Invalid tokens and a retrieved key set with no matching key fail authentication. JWKS network, timeout, or malformed-key failures fail closed as an identity-provider availability error. Cached keys can remain trusted until the cache expires; the token-age limit is a separate bound.

A signed organization claim is only a candidate. The API checks that the verified `sub` has an active membership in that organization before minting a trusted principal and tenant context. Client-supplied organization headers are ignored. Membership grants tenant eligibility, while the proposed role/action matrix remains default-deny and requires product-owner approval before write routes are added (see [ADR-006](docs/architecture/ADR-006-role-authorization.md)).

No identity provider is selected. The `org_id` claim appears in test fixtures only; it is not an approved provider mapping. Do not copy provider values into deployment configuration until the provider's documented access-token contract and claim mapping are confirmed.

## Tenant context, roles, and PostgreSQL RLS

Every tenant-data operation must use the trusted tenant context and execute in a transaction that sets `app.tenant_id` with parameterized, transaction-local `set_config`. Commit and rollback both return the pooled connection without a persistent tenant setting. The membership repository uses a separate authorization pool and database role.

The local role design separates:

- `installpass_app`: restricted tenant-data runtime role, subject to forced RLS.
- `installpass_auth`: authorization role restricted to membership reads.
- Migration/admin credentials: privileged setup and schema changes only; never for application queries.

Migrations `0001_tenant_isolation.sql`, `0002_organization_memberships.sql`, and `0003_restrict_auth_role.sql` set up tenant policies, memberships, and restricted authorization-role grants. Migration `0004_restrict_public_temp.sql` removes the database-wide TEMP grant from PUBLIC; InstallPass must use a dedicated database, and the migration role must be authorized to change its database privileges. RLS is defense in depth; it does not verify tokens or memberships. `lifecycle_events` has no application `UPDATE` or `DELETE` privilege and has an immutability trigger. Temporal relationships enforce `valid_to IS NULL OR valid_to > valid_from`.

The integration tests seed synthetic data using a setup owner, then make isolation assertions through the restricted runtime and authorization roles. This repository's local or CI test results do not validate deployed credentials, grants, policies, or operational configuration. See [tenant isolation and security](docs/security/tenant-isolation.md).

## Runtime endpoints

| Method | Path | Access | Response |
| --- | --- | --- | --- |
| `GET` | `/health` | Public liveness check | `{"status":"ok"}` |

No other runtime API endpoint is currently registered. The authenticated tenant test routes are not included in the production app.

## Configuration

Copy `.env.example` to `.env` for local development. The file contains local-only database and MinIO examples; do not reuse development credentials in a deployment. Authentication remains unconfigured while the identity-provider fields are blank.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL for the restricted `installpass_app` tenant-data role. |
| `AUTHORIZATION_DATABASE_URL` | Separate PostgreSQL URL for the restricted `installpass_auth` membership lookup role. |
| `MIGRATION_DATABASE_URL` | Privileged PostgreSQL URL used only by `pnpm db:migrate`. |
| `AUTH_TOKEN_PROFILE` | Must explicitly be `rfc9068` to enable the supported access-token profile. |
| `AUTH_ISSUER` | HTTPS issuer published by the selected identity provider; no provider value is established. |
| `AUTH_AUDIENCE` | API audience configured with that provider; no value is established. |
| `AUTH_JWKS_URL` | HTTPS JWKS endpoint published by that provider; no value is established. |
| `AUTH_ALLOWED_CLIENT_IDS` | Comma-separated allowlist of valid access-token `client_id` values. |
| `AUTH_ORGANIZATION_CLAIM` | Explicit provider claim name mapped to an InstallPass organization ID; no mapping is approved. |
| `S3_ENDPOINT` | S3-compatible object-store endpoint (MinIO locally). |
| `S3_KEY`, `S3_SECRET` | Object-store credentials. |
| `S3_BUCKET` | Evidence bucket name; local example uses `installpass-evidence`. |
| `INSTALLPASS_TENANT_TEST_DATABASE_URL` | CI-only URL for an isolated local `installpass_test` PostgreSQL database. Do not set it to a production database. |

## Install and local development

Prerequisites: Node.js LTS (the repository uses `.nvmrc`), pnpm 11.9.0, and Docker Engine with the Compose plugin.

```sh
cp .env.example .env
pnpm install
docker compose -f infra/docker-compose.yml up -d postgres minio
pnpm db:migrate
pnpm dev
```

`pnpm db:migrate` requires the separate privileged `MIGRATION_DATABASE_URL`. `pnpm dev` also ensures the Compose services are started, then runs the API on port 3000 and the web placeholder on port 3001. The API can be checked at `http://localhost:3000/health`.

`pnpm db:reset` removes the local Compose volumes and recreates PostgreSQL and MinIO; it destroys local database data. It is not a deployment command.

## Development commands

```sh
pnpm lint
pnpm build
pnpm --filter @installpass/api typecheck
pnpm typecheck:test
pnpm test
pnpm test:tenant:unit
pnpm test:tenant:integration
pnpm test:tenant
pnpm test:integration
```

`pnpm test` runs the core package's unit test. `pnpm test:tenant:unit` runs auth, JWKS, middleware, and authorization unit tests. `pnpm test:tenant:integration` runs the PostgreSQL 16 tenant suite using Testcontainers locally; it requires an available Docker Engine. CI supplies its own PostgreSQL 16 service. `pnpm test:tenant` runs both tenant suites. The general `pnpm test:integration` command currently uses `--passWithNoTests`; tenant-security integration coverage is in `tests/tenant` and is invoked by `pnpm test:tenant`.

## Validation results

Local validation was run on 2026-12-18 with Node.js v24.13.0, pnpm 11.9.0, and Docker CLI 29.4.0:

- `pnpm install --frozen-lockfile`: passed; all five workspace projects were up to date.
- `pnpm lint`: passed.
- `pnpm build`: passed, including the Next.js 14.2.35 production build.
- `pnpm --filter @installpass/api typecheck`: passed.
- `pnpm typecheck:test`: passed.
- `pnpm test`: passed, 1 core unit test.
- `pnpm test:tenant:unit`: passed, 21 unit tests.
- `pnpm test:integration`: exited successfully but found no test files; this is not integration coverage.
- `pnpm test:tenant:integration`: failed during setup. All 21 PostgreSQL tests were skipped because Testcontainers could not find a working container runtime.
- `pnpm test:tenant`: failed overall for the same PostgreSQL setup error, after the 21 unit tests passed.
- Docker Engine check: failed because the Docker Desktop Linux-engine named pipe was unavailable. No PostgreSQL isolation assertions ran locally.
- After the security fixes, a fresh install in the isolated consolidation checkout could not be completed locally: the default pnpm store failed to open its SQLite database, and a checkout-local store could not resolve registry.npmjs.org (ENOTFOUND). Lint, build, and test commands were therefore not rerun locally on the final patch.

GitHub Actions run 50507466958 on commit `fe27763` passed on 2026-12-19: frozen install, lint, build, API typecheck, test typecheck, `pnpm test` (1 test), tenant unit tests (21 tests), and PostgreSQL 16 tenant integration tests (21 tests) all passed ([CI run](https://github.com/kauand3v/installpass/actions/runs/50507466958)). The integration tests ran against the workflow's PostgreSQL 16 service using restricted runtime and authorization roles. This validates the CI test setup only; deployed credentials, policies, and infrastructure remain unverified.

## Implemented and planned scope

**Implemented:** executable monorepo bootstrap, placeholder web app, health endpoint, PostgreSQL/MinIO local infrastructure, SQL role and RLS foundation, OIDC access-token verifier, membership authorization, trusted transaction-local tenant context, and security tests.

**Planned:** passport domain and version behavior, authenticated product endpoints, organizations and operational workflows, evidence upload and retrieval, user-facing product flows, operational audit/observability, and deployment automation. Roadmap phases remain subject to [open questions](docs/open-questions.md). No AI, 3D, microservices, or manufacturer connectors may be started before Phase 4.

## Readiness blockers

- Select an identity provider and confirm its access-token profile, issuer, audience, JWKS endpoint, client IDs, and organization-claim mapping.
- Provision and inspect separate production runtime, authorization, and migration roles; verify deployed RLS policies and lifecycle-event privileges.
- Run the full PostgreSQL 16 isolation suite in an available Docker/CI environment and review its results. Passing tests alone do not establish production isolation.
- Implement and review the actual passport/business vertical slices, input validation, operational audit logging, evidence access controls, backups, monitoring, secret management, and deployment controls.
- Complete a production security and operational review before using customer data.

This checkpoint is for engineering review only. Do not claim production readiness or use production customer data.
