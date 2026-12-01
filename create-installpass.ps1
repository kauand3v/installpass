$ErrorActionPreference = 'Stop'

# InstallPass scaffold generator
# Creates a starter modular-monolith workspace. Existing files are never overwritten.

$Root = Join-Path (Get-Location) 'InstallPass'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function New-Directory {
    param([string]$RelativePath)
    $FullPath = Join-Path $Root $RelativePath
    if (-not (Test-Path $FullPath)) {
        New-Item -ItemType Directory -Path $FullPath -Force | Out-Null
    }
}

function New-TextFile {
    param(
        [string]$RelativePath,
        [string]$Content = ''
    )
    $FullPath = Join-Path $Root $RelativePath
    $Parent = Split-Path -Parent $FullPath
    if ($Parent -and -not (Test-Path $Parent)) {
        New-Item -ItemType Directory -Path $Parent -Force | Out-Null
    }
    if (-not (Test-Path $FullPath)) {
        [System.IO.File]::WriteAllText($FullPath, $Content, $Utf8NoBom)
        Write-Host "Created: $RelativePath" -ForegroundColor Green
    }
    else {
        Write-Host "Skipped (already exists): $RelativePath" -ForegroundColor Yellow
    }
}

$Directories = @(
    'apps/api/src/core/config',
    'apps/api/src/core/database',
    'apps/api/src/modules/health',
    'apps/api/src/modules/organizations',
    'apps/api/src/modules/customers',
    'apps/api/src/modules/sites',
    'apps/api/src/modules/assets',
    'apps/api/src/modules/installations',
    'apps/api/src/modules/scheduling',
    'apps/api/src/modules/work-orders',
    'apps/api/src/modules/maintenance',
    'apps/api/src/modules/documents',
    'apps/api/test',
    'apps/web/src/app',
    'apps/web/src/components',
    'apps/web/src/features/customers',
    'apps/web/src/features/assets',
    'apps/web/src/features/installations',
    'apps/web/src/features/scheduling',
    'apps/web/src/features/work-orders',
    'apps/web/src/lib',
    'packages/contracts/src',
    'packages/shared/src',
    'database/migrations',
    'database/seeds',
    'docs/product',
    'docs/architecture/decisions',
    'docs/domain',
    'docs/security',
    'docs/development',
    'infra/postgres',
    'scripts',
    'tests/integration'
)
foreach ($Directory in $Directories) { New-Directory $Directory }

$Files = [ordered]@{}

$Files['.gitignore'] = @'
node_modules/
.next/
dist/
build/
coverage/
.env
.env.*.local
!.env.example
*.log
.DS_Store
Thumbs.db
.idea/
.vscode/
'@

$Files['.editorconfig'] = @'
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
indent_style = space
indent_size = 2

[*.md]
trim_trailing_whitespace = false
'@

$Files['.env.example'] = @'
NODE_ENV=development
API_PORT=4000
WEB_ORIGIN=http://localhost:3000
DATABASE_URL=postgresql://installpass:installpass_dev@localhost:5432/installpass
POSTGRES_DB=installpass
POSTGRES_USER=installpass
POSTGRES_PASSWORD=installpass_dev
'@

$Files['package.json'] = @'
{
  "name": "installpass",
  "private": true,
  "scripts": {
    "dev": "pnpm --parallel --filter @installpass/api --filter @installpass/web dev",
    "dev:api": "pnpm --filter @installpass/api dev",
    "dev:web": "pnpm --filter @installpass/web dev",
    "build": "pnpm --recursive build",
    "typecheck": "pnpm --recursive typecheck",
    "db:up": "docker compose up -d postgres",
    "db:down": "docker compose down"
  },
  "devDependencies": {
    "typescript": "latest"
  }
}
'@

$Files['pnpm-workspace.yaml'] = @'
packages:
  - "apps/*"
  - "packages/*"
'@

$Files['tsconfig.base.json'] = @'
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true
  }
}
'@

$Files['docker-compose.yml'] = @'
services:
  postgres:
    image: postgres:17-alpine
    container_name: installpass-postgres
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-installpass}
      POSTGRES_USER: ${POSTGRES_USER:-installpass}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-installpass_dev}
    ports:
      - "5432:5432"
    volumes:
      - installpass_postgres_data:/var/lib/postgresql/data
      - ./infra/postgres/init.sql:/docker-entrypoint-initdb.d/001-init.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-installpass} -d ${POSTGRES_DB:-installpass}"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  installpass_postgres_data:
'@

$Files['README.md'] = @'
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
'@

$Files['apps/api/package.json'] = @'
{
  "name": "@installpass/api",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/server.js",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "dependencies": {
    "@fastify/cors": "latest",
    "dotenv": "latest",
    "fastify": "latest",
    "pg": "latest",
    "zod": "latest"
  },
  "devDependencies": {
    "@types/node": "latest",
    "@types/pg": "latest",
    "tsx": "latest",
    "typescript": "latest"
  }
}
'@

$Files['apps/api/tsconfig.json'] = @'
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "types": ["node"]
  },
  "include": ["src/**/*.ts"]
}
'@

$Files['apps/api/src/core/config/env.ts'] = @'
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
});

export const env = envSchema.parse(process.env);
'@

$Files['apps/api/src/core/database/pool.ts'] = @'
import pg from "pg";
import { env } from "../config/env.js";

export const db = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
});

// TODO: Add graceful shutdown and database connectivity checks.
'@

$Files['apps/api/src/modules/health/health.routes.ts'] = @'
import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async () => ({
    status: "ok",
    service: "installpass-api",
  }));
}
'@

$Files['apps/api/src/app.ts'] = @'
import Fastify from "fastify";
import cors from "@fastify/cors";
import { env } from "./core/config/env.js";
import { healthRoutes } from "./modules/health/health.routes.js";

export async function buildApp() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: env.WEB_ORIGIN,
  });

  await app.register(healthRoutes);

  // TODO: Register business modules after their authorization boundaries exist.
  return app;
}
'@

$Files['apps/api/src/server.ts'] = @'
import { buildApp } from "./app.js";
import { env } from "./core/config/env.js";

const app = await buildApp();

try {
  await app.listen({ host: "0.0.0.0", port: env.API_PORT });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
'@

$Files['apps/web/package.json'] = @'
{
  "name": "@installpass/web",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "next": "latest",
    "react": "latest",
    "react-dom": "latest"
  },
  "devDependencies": {
    "@types/node": "latest",
    "@types/react": "latest",
    "@types/react-dom": "latest",
    "typescript": "latest"
  }
}
'@

$Files['apps/web/tsconfig.json'] = @'
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "allowJs": true,
    "jsx": "preserve",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"]
    }
  },
  "include": ["next-env.d.ts", ".next/types/**/*.ts", "src/**/*.ts", "src/**/*.tsx"],
  "exclude": ["node_modules"]
}
'@

$Files['apps/web/next.config.ts'] = @'
import type { NextConfig } from "next";

const nextConfig: NextConfig = {};
export default nextConfig;
'@

$Files['apps/web/src/app/layout.tsx'] = @'
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "InstallPass",
  description: "Field Service & Asset Lifecycle Management",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
'@

$Files['apps/web/src/app/page.tsx'] = @'
export default function HomePage() {
  return (
    <main className="shell">
      <header className="topbar">
        <span className="brand">InstallPass</span>
        <span className="status">Concept / MVP scaffold</span>
      </header>
      <section className="hero">
        <p className="eyebrow">FIELD SERVICE & ASSET LIFECYCLE</p>
        <h1>Every installation.<br />One operational history.</h1>
        <p className="intro">
          A workspace concept for connecting customers, sites, equipment,
          installations, technicians, and maintenance records.
        </p>
        <div className="notice">
          This is an early development scaffold. Core product workflows are not implemented yet.
        </div>
      </section>
    </main>
  );
}
'@

$Files['apps/web/src/app/globals.css'] = @'
:root { color-scheme: dark; --bg: #090b10; --panel: #121722; --text: #f4f6fb; --muted: #9aa5b5; --line: #263041; --accent: #7c9cff; }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; background: var(--bg); color: var(--text); font-family: Arial, Helvetica, sans-serif; }
.shell { min-height: 100vh; padding: 32px clamp(20px, 6vw, 88px); }
.topbar { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--line); padding-bottom: 20px; }
.brand { font-size: 19px; font-weight: 700; letter-spacing: -.04em; }
.status { color: var(--muted); font-size: 12px; border: 1px solid var(--line); border-radius: 999px; padding: 7px 11px; }
.hero { max-width: 850px; margin: clamp(90px, 17vh, 170px) auto 0; }
.eyebrow { color: var(--accent); font-size: 12px; font-weight: 700; letter-spacing: .16em; }
h1 { font-size: clamp(44px, 8vw, 82px); line-height: .98; letter-spacing: -.065em; margin: 22px 0; }
.intro { max-width: 620px; color: var(--muted); font-size: 18px; line-height: 1.7; }
.notice { margin-top: 36px; border: 1px solid var(--line); background: var(--panel); border-radius: 12px; padding: 16px 18px; color: #cbd4e2; font-size: 14px; }
'@

$Files['packages/contracts/package.json'] = @'
{ "name": "@installpass/contracts", "version": "0.0.1", "private": true, "type": "module", "main": "src/index.ts" }
'@
$Files['packages/contracts/src/index.ts'] = @'
// Shared API contracts and validation schemas will live here.
// TODO: Define request/response schemas after the first domain workflows are designed.
export {};
'@
$Files['packages/shared/package.json'] = @'
{ "name": "@installpass/shared", "version": "0.0.1", "private": true, "type": "module", "main": "src/index.ts" }
'@
$Files['packages/shared/src/index.ts'] = @'
// Shared utilities and framework-independent types will live here.
export {};
'@

$Files['database/migrations/0001_initial_schema.sql'] = @'
-- InstallPass initial schema placeholder.
-- Define organization, user, customer, site, asset, installation, appointment,
-- work_order, maintenance_record, support_request, and document tables here.
-- Add tenant_id constraints and isolation tests before using tenant-owned data.
'@
$Files['infra/postgres/init.sql'] = @'
-- Local PostgreSQL initialization entry point.
-- Application schema changes belong in versioned files under database/migrations.
'@

$Files['docs/architecture/system-overview.md'] = @'
# System Overview

InstallPass starts as a modular monolith: one API application with explicit business modules and controlled module boundaries. The web application is a separate client. Avoid microservices until operational requirements justify them.

## Initial components

- Web: Next.js / React.
- API: TypeScript / Fastify modular monolith.
- Data: PostgreSQL.
- Files: object storage adapter to be selected later.
- Background work: introduce a queue only when a real asynchronous workflow requires it.
'@
$Files['docs/architecture/decisions/0001-modular-monolith.md'] = @'
# ADR 0001: Start with a Modular Monolith

- Status: Accepted for initial scaffold
- Decision: Organize business capabilities as modules inside one API application.
- Context: The product is early and does not yet justify distributed services.
- Consequences: Simpler local development and deployment; module boundaries must be enforced in code and tests.
'@
$Files['docs/domain/data-model.md'] = @'
# Domain Model

The initial domain includes Organization, User, Customer, Site, Installation, Asset, Appointment, WorkOrder, MaintenanceRecord, SupportRequest, Document, and ServiceRecord.

Define ownership, relationships, lifecycle states, constraints, and tenant ownership before implementing migrations.
'@
$Files['docs/security/tenant-isolation.md'] = @'
# Tenant Isolation and Security

Tenant isolation is a release blocker, not a later enhancement. Every tenant-owned query and background job must use an authorized organization context. Implement authentication, permission checks, PostgreSQL role strategy, RLS where appropriate, and adversarial cross-tenant tests before using real customer data.
'@
$Files['docs/development/setup.md'] = @'
# Development Setup

1. Install Node.js LTS, pnpm, and Docker.
2. Copy `.env.example` to `.env`.
3. Run `pnpm install`.
4. Run `docker compose up -d postgres`.
5. Run `pnpm dev`.

The API health endpoint is available at `http://localhost:4000/health`; the web app runs at `http://localhost:3000`.
'@
$Files['docs/development/roadmap.md'] = @'
# Development Roadmap

1. Foundation: architecture, discovery, domain model, and security requirements.
2. MVP: organization, authentication, customers, sites, assets, installations, QR identification, technicians, scheduling, work orders, and basic maintenance history.
3. Operational expansion: maintenance plans, support requests, customer portal, reminders, and reports.
4. Integrations and automation.
5. Spatial visualization and advanced capabilities only after core workflows are validated.
'@
$Files['tests/integration/README.md'] = @'
# Integration Tests

Add integration tests for tenant boundaries, core customer/site/asset workflows, work-order lifecycle, and persistence. Tests must include attempts to read or modify records belonging to another tenant.
'@
$Files['apps/api/test/README.md'] = @'
# API Tests

Add unit and integration tests here. Do not treat untested authorization or tenant filtering as production-ready.
'@

# Create base module files. These are intentional placeholders, not implemented business logic.
$Modules = @('organizations','customers','sites','assets','installations','scheduling','work-orders','maintenance','documents')
foreach ($Module in $Modules) {
    $Label = (Get-Culture).TextInfo.ToTitleCase($Module.Replace('-', ' '))
    $Files["apps/api/src/modules/$Module/$Module.types.ts"] = "// TODO: Define $Label domain types and validation contracts.`nexport {};`n"
    $Files["apps/api/src/modules/$Module/$Module.repository.ts"] = "// TODO: Implement PostgreSQL persistence for $Label.`n// All tenant-owned queries must enforce organization scope.`nexport {};`n"
    $Files["apps/api/src/modules/$Module/$Module.service.ts"] = "// TODO: Implement $Label use cases and business rules.`nexport {};`n"
    $Files["apps/api/src/modules/$Module/$Module.routes.ts"] = "// TODO: Register authenticated routes for $Label after authorization is implemented.`nexport {};`n"
}

foreach ($Entry in $Files.GetEnumerator()) {
    New-TextFile -RelativePath $Entry.Key -Content $Entry.Value
}

$SpecSource = Join-Path $PSScriptRoot 'PRODUCT-SPEC.md'
$SpecTarget = Join-Path $Root 'docs/product/PRODUCT-SPEC.md'
if ((Test-Path $SpecSource) -and -not (Test-Path $SpecTarget)) {
    Copy-Item -LiteralPath $SpecSource -Destination $SpecTarget
    Write-Host 'Copied: docs/product/PRODUCT-SPEC.md' -ForegroundColor Green
}
elseif (-not (Test-Path $SpecSource)) {
    Write-Warning 'PRODUCT-SPEC.md was not found beside this script. The generated scaffold still contains a README and product documentation placeholders.'
}

Write-Host ''
Write-Host 'InstallPass scaffold created at:' -ForegroundColor Cyan
Write-Host $Root -ForegroundColor Cyan
Write-Host ''
Write-Host 'Next steps:' -ForegroundColor Yellow
Write-Host '  cd InstallPass'
Write-Host '  Copy-Item .env.example .env'
Write-Host '  pnpm install'
Write-Host '  docker compose up -d postgres'
Write-Host '  pnpm dev'
Write-Host ''
Write-Host 'Note: this creates starter files only. It does not implement the full product or make it production-ready.' -ForegroundColor Yellow
