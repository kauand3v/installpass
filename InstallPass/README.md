# InstallPass

Field Service & Asset Lifecycle Management Platform.

InstallPass is a proposed B2B SaaS platform for businesses that install, maintain, inspect, repair, and support equipment at customer locations.

## Repository status

This repository is an initial engineering scaffold. The product specification describes the intended product; most modules in this scaffold are placeholders and are not implemented yet.

## Initial architecture

- `apps/api`: TypeScript API organized as a modular monolith.
- `apps/web`: Next.js web application.
- `packages/contracts`: shared API contracts and schemas.
- `packages/shared`: shared utilities and types.
- `database`: database migrations and seeds.
- `docs`: product, domain, architecture, security, and development documentation.

## Prerequisites

- Node.js LTS
- pnpm
- Docker Desktop (or Docker Engine with Compose)

## Getting started

1. Copy `.env.example` to `.env` and adjust values if necessary.
2. Install dependencies: `pnpm install`.
3. Start PostgreSQL: `docker compose up -d postgres`.
4. Start the API and web app: `pnpm dev`.

The API currently exposes only a health endpoint. The business modules are scaffolding for future implementation.

## Important

Do not use this scaffold with real customer data or in production before implementing authentication, authorization, tenant isolation, migrations, validation, audit logging, backups, and security testing.