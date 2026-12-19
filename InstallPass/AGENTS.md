# InstallPass engineering guide

InstallPass is a B2B SaaS Installation Passport & Infrastructure Intelligence platform for equipment installed at customer locations.
It maintains a trusted, versioned passport for systems and assets, connecting their identity, evidence, lifecycle, and relationships.
It is not a CRM or a generic FSM; it is a passport core with connected operations.

## Required stack

- TypeScript with `strict` enabled.
- pnpm workspaces.
- Fastify or Hono for the API.
- PostgreSQL 16; MinIO with S3-compatible object storage.
- Docker Compose for local infrastructure.
- Vitest for unit tests and testcontainers for integration tests.

## Expected structure

```text
apps/api/       HTTP API
apps/web/       Web application
packages/core/  Domain model and application logic
packages/db/    Persistence and migrations
infra/          Local and deployable infrastructure
tests/          Cross-package and integration tests
```

The README documents the Phase 0 bootstrap and its current limitations. Keep package paths aligned with the structure above.

## Canonical commands

`pnpm dev`, `pnpm build`, `pnpm test`, `pnpm test:integration`, `pnpm test:tenant`, `pnpm db:migrate`, `pnpm db:reset`.

These commands are the intended interface; do not add manifests or implementation solely to make them run as part of this governance setup.

## Inviolable rules

1. Every query against a tenant-scoped table must run through tenant context.
2. No HTTP handler may access the database without tenant middleware.
3. `lifecycle_events` is immutable: no `UPDATE` or `DELETE`.
4. Temporal relations must enforce `valid_to IS NULL OR valid_to > valid_from`.
5. Never commit unless `pnpm test:tenant` passes.
6. No AI, 3D, microservices, or manufacturer connectors before Phase 4 of the README roadmap.

## Change practices

- Use Conventional Commits and keep pull requests small; each PR includes a test.
- Propose and implement changes as a vertical slice: migration, domain behavior, endpoint, and test together.
- Preserve tenant isolation and provenance across every slice.
- Do not introduce application code when the task is limited to governance or documentation.
