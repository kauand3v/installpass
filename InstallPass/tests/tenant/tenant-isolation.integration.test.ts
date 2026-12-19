import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOrganizationMembershipRepository,
} from "../../apps/api/src/core/auth/membership-repository.js";
import { createTestTokenTools } from "../../apps/api/test/auth-test-helpers.js";
import { createTenantApiTestApp } from "../../apps/api/test/tenant-api-test-app.js";
import { applyMigrations } from "../../scripts/db-migrate.mjs";
import {
  createDatabasePool,
  TenantContextError,
  withMembershipAuthorizationTransaction,
  type Pool,
  type TenantContext,
} from "../../packages/db/src/index.js";
import { withTenantTransactionForRlsTest as withTenantTransaction } from "./tenant-test-transactions.js";

const ORGANIZATION_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORGANIZATION_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PASSPORT_A = "10000000-0000-4000-8000-000000000001";
const PASSPORT_B = "20000000-0000-4000-8000-000000000002";
const ASSET_A = "30000000-0000-4000-8000-000000000003";
const ASSET_B = "40000000-0000-4000-8000-000000000004";
const DOCUMENT_A = "50000000-0000-4000-8000-000000000005";
const DOCUMENT_B = "60000000-0000-4000-8000-000000000006";
const EVIDENCE_A = "70000000-0000-4000-8000-000000000007";
const EVIDENCE_B = "80000000-0000-4000-8000-000000000008";
const LIFECYCLE_EVENT_A = "90000000-0000-4000-8000-000000000009";

const APP_ROLE_PASSWORD = "tenant-test-password";
const AUTH_ROLE_PASSWORD = "authorization-test-password";
const SUBJECT_A = "subject-a";
const SUBJECT_REVOKED = "subject-revoked";
const SUBJECT_B = "subject-b";
const tenantA: TenantContext = { organizationId: ORGANIZATION_A };
const tenantB: TenantContext = { organizationId: ORGANIZATION_B };

let container: StartedPostgreSqlContainer | undefined;
let ownerPool: ReturnType<typeof createDatabasePool> | undefined;
let appPool: ReturnType<typeof createDatabasePool> | undefined;
let authorizationPool: ReturnType<typeof createDatabasePool> | undefined;
let tokenTools: Awaited<ReturnType<typeof createTestTokenTools>> | undefined;
let authenticationApp: ReturnType<typeof createTenantApiTestApp> | undefined;

function connectionString(user: string, password: string): string {
  const configuredUrl = process.env.INSTALLPASS_TENANT_TEST_DATABASE_URL;
  const url = configuredUrl
    ? validatedTestDatabaseUrl(configuredUrl)
    : container?.getConnectionUri()
      ? new URL(container.getConnectionUri())
      : undefined;
  if (!url) throw new Error("PostgreSQL test database has not been configured");
  url.username = user;
  url.password = password;
  return url.toString();
}

function validatedTestDatabaseUrl(value: string): URL {
  if (process.env.CI !== "true") {
    throw new Error("INSTALLPASS_TENANT_TEST_DATABASE_URL is accepted only in CI");
  }
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname !== "/installpass_test" ||
    !["127.0.0.1", "localhost"].includes(url.hostname)
  ) {
    throw new Error("CI tenant tests require an isolated local installpass_test PostgreSQL database");
  }
  return url;
}

beforeAll(async () => {
  const configuredUrl = process.env.INSTALLPASS_TENANT_TEST_DATABASE_URL;
  if (configuredUrl) {
    ownerPool = createDatabasePool(validatedTestDatabaseUrl(configuredUrl).toString());
  } else {
    container = await new PostgreSqlContainer("postgres:16")
      .withDatabase("installpass_test")
      .withUsername("installpass_owner")
      .withPassword("installpass-owner-test-password")
      .start();
    ownerPool = createDatabasePool(connectionString("installpass_owner", "installpass-owner-test-password"));
  }
  const version = await ownerPool.query<{ server_version_num: string }>("SHOW server_version_num");
  expect(version.rows[0]?.server_version_num).toMatch(/^16\d{4}$/);

  await ownerPool.query(`
    CREATE ROLE installpass_app
      LOGIN PASSWORD '${APP_ROLE_PASSWORD}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS
  `);
  await ownerPool.query(`
    CREATE ROLE installpass_auth
      LOGIN PASSWORD '${AUTH_ROLE_PASSWORD}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS
  `);
  await applyMigrations(ownerPool);

  appPool = createDatabasePool(connectionString("installpass_app", APP_ROLE_PASSWORD), { max: 4 });
  authorizationPool = createDatabasePool(connectionString("installpass_auth", AUTH_ROLE_PASSWORD), { max: 1 });
  await ownerPool.query(
    "INSERT INTO organizations (id, name) VALUES ($1, $2), ($3, $4)",
    [ORGANIZATION_A, "Organization A", ORGANIZATION_B, "Organization B"],
  );
  await ownerPool.query(
    `INSERT INTO organization_memberships (organization_id, subject_id, role, status, revoked_at)
     VALUES ($1, $2, 'admin', 'active', NULL),
            ($1, $3, 'member', 'revoked', now()),
            ($4, $5, 'viewer', 'active', NULL)`,
    [ORGANIZATION_A, SUBJECT_A, SUBJECT_REVOKED, ORGANIZATION_B, SUBJECT_B],
  );
  await ownerPool.query(
    "INSERT INTO passports (id, organization_id, subject_id) VALUES ($1, $2, $3), ($4, $5, $6)",
    [PASSPORT_A, ORGANIZATION_A, "IP-SYS-TEST-A", PASSPORT_B, ORGANIZATION_B, "IP-SYS-TEST-B"],
  );
  await ownerPool.query(
    "INSERT INTO assets (id, organization_id, name) VALUES ($1, $2, $3), ($4, $5, $6)",
    [ASSET_A, ORGANIZATION_A, "Asset A", ASSET_B, ORGANIZATION_B, "Asset B"],
  );
  await ownerPool.query(
    "INSERT INTO documents (id, organization_id, filename) VALUES ($1, $2, $3), ($4, $5, $6)",
    [DOCUMENT_A, ORGANIZATION_A, "a.pdf", DOCUMENT_B, ORGANIZATION_B, "b.pdf"],
  );
  await ownerPool.query(
    "INSERT INTO evidence (id, organization_id, document_id, description) VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)",
    [EVIDENCE_A, ORGANIZATION_A, DOCUMENT_A, "Evidence A", EVIDENCE_B, ORGANIZATION_B, DOCUMENT_B, "Evidence B"],
  );
  await ownerPool.query(
    "INSERT INTO lifecycle_events (id, organization_id, event_type) VALUES ($1, $2, $3)",
    [LIFECYCLE_EVENT_A, ORGANIZATION_A, "passport.created"],
  );
  await ownerPool.query(
    "INSERT INTO relationships (id, organization_id, subject_id, related_subject_id, valid_from) VALUES ($1, $2, $3, $4, now())",
    ["a0000000-0000-4000-8000-00000000000a", ORGANIZATION_A, "IP-SYS-TEST-A", "IP-AST-TEST-A"],
  );

  tokenTools = await createTestTokenTools();
  authenticationApp = createTenantApiTestApp(
    tokenTools.verifier,
    createOrganizationMembershipRepository(authDatabasePool()),
    applicationPool(),
  );
}, 120_000);

afterAll(async () => {
  await authenticationApp?.close();
  await authorizationPool?.end();
  await appPool?.end();
  await ownerPool?.end();
  await container?.stop();
});

function applicationPool(): Pool {
  if (!appPool) throw new Error("Application-role pool has not been initialized");
  return appPool;
}

function authDatabasePool(): Pool {
  if (!authorizationPool) throw new Error("Authorization-role pool has not been initialized");
  return authorizationPool;
}

function testTokens(): Awaited<ReturnType<typeof createTestTokenTools>> {
  if (!tokenTools) throw new Error("Test token keys have not been initialized");
  return tokenTools;
}

function authApp(): NonNullable<typeof authenticationApp> {
  if (!authenticationApp) throw new Error("Authentication app has not been initialized");
  return authenticationApp;
}

describe("tenant row-level security and database role", () => {
  it("runs under a non-superuser, non-owner role without BYPASSRLS", async () => {
    const result = await applicationPool().query(`
      SELECT current_user AS role_name, role.rolsuper, role.rolbypassrls,
             pg_get_userbyid(table_row.relowner) AS table_owner
      FROM pg_roles AS role
      JOIN pg_class AS table_row ON table_row.relname = 'passports'
      JOIN pg_namespace AS schema_row ON schema_row.oid = table_row.relnamespace
      WHERE schema_row.nspname = 'public' AND role.rolname = current_user
    `);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      role_name: "installpass_app",
      rolsuper: false,
      rolbypassrls: false,
    });
    expect(result.rows[0]?.table_owner).not.toBe("installpass_app");
  });

  it("uses a separate restricted authorization role for membership lookups", async () => {
    const result = await authDatabasePool().query(`
      SELECT current_user AS role_name, role.rolsuper, role.rolbypassrls,
             role.rolinherit, role.rolcreatedb, role.rolcreaterole,
             has_table_privilege(current_user, 'organization_memberships', 'SELECT') AS can_select,
             has_table_privilege(current_user, 'organization_memberships', 'INSERT') AS can_insert,
             has_table_privilege(current_user, 'organization_memberships', 'UPDATE') AS can_update,
             has_table_privilege(current_user, 'organization_memberships', 'DELETE') AS can_delete,
             has_database_privilege(current_user, current_database(), 'TEMP') AS can_create_temporary_tables,
             pg_get_userbyid(table_row.relowner) AS table_owner
      FROM pg_roles AS role
      JOIN pg_class AS table_row ON table_row.relname = 'organization_memberships'
      JOIN pg_namespace AS schema_row ON schema_row.oid = table_row.relnamespace
      WHERE schema_row.nspname = 'public' AND role.rolname = current_user
    `);

    expect(result.rows[0]).toMatchObject({
      role_name: "installpass_auth",
      rolsuper: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcreatedb: false,
      rolcreaterole: false,
      can_select: true,
      can_insert: false,
      can_update: false,
      can_delete: false,
      can_create_temporary_tables: false,
    });
    expect(result.rows[0]?.table_owner).not.toBe("installpass_auth");
    await expect(authDatabasePool().query("SELECT subject_id FROM organization_memberships"))
      .resolves.toMatchObject({ rows: [] });
    await expect(authDatabasePool().query("CREATE TEMP TABLE auth_role_temp_probe (value text)"))
      .rejects.toMatchObject({ code: "42501" });
    await expect(authDatabasePool().query("SELECT id FROM passports"))
      .rejects.toMatchObject({ code: "42501" });
    await expect(applicationPool().query("SELECT subject_id FROM organization_memberships"))
      .rejects.toMatchObject({ code: "42501" });
    await expect(authDatabasePool().query(
      "INSERT INTO organization_memberships (organization_id, subject_id, role, status) VALUES ($1, $2, 'member', 'active')",
      [ORGANIZATION_A, "unauthorized-write"],
    )).rejects.toMatchObject({ code: "42501" });
    await expect(authDatabasePool().query(
      "UPDATE organization_memberships SET role = 'owner' WHERE organization_id = $1 AND subject_id = $2",
      [ORGANIZATION_A, SUBJECT_A],
    )).rejects.toMatchObject({ code: "42501" });
    await expect(authDatabasePool().query(
      "DELETE FROM organization_memberships WHERE organization_id = $1 AND subject_id = $2",
      [ORGANIZATION_A, SUBJECT_A],
    )).rejects.toMatchObject({ code: "42501" });
  });

  it("retries a transient failed authorization-role check after privileges recover", async () => {
    const repository = createOrganizationMembershipRepository(authDatabasePool());
    await ownerPool?.query("REVOKE SELECT ON organization_memberships FROM installpass_auth");

    await expect(repository.findMembership({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A }))
      .rejects.toThrow("Authorization database role is not restricted");

    await ownerPool?.query("GRANT SELECT ON organization_memberships TO installpass_auth");
    const restoredPrivilege = await ownerPool?.query<{ can_select: boolean }>(
      "SELECT has_table_privilege('installpass_auth', 'public.organization_memberships', 'SELECT') AS can_select",
    );
    expect(restoredPrivilege?.rows[0]?.can_select).toBe(true);
    const authorizationSession = await authDatabasePool().query<{ role_name: string; can_select: boolean }>(
      "SELECT current_user AS role_name, has_table_privilege(current_user, 'public.organization_memberships', 'SELECT') AS can_select",
    );
    expect(authorizationSession.rows[0]).toEqual({ role_name: 'installpass_auth', can_select: true });
    await expect(repository.findMembership({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A }))
      .resolves.toMatchObject({ role: "admin", status: "active" });
  });

  it("fails closed when effective authorization privileges expand through role membership", async () => {
    const owner = ownerPool;
    if (!owner) throw new Error("Database setup owner is unavailable");
    await owner.query("CREATE ROLE installpass_auth_write_test NOLOGIN");
    await owner.query("GRANT UPDATE ON assets TO installpass_auth_write_test");
    await owner.query("ALTER ROLE installpass_auth INHERIT");
    await owner.query("GRANT installpass_auth_write_test TO installpass_auth");
    await authorizationPool?.end();
    authorizationPool = createDatabasePool(connectionString("installpass_auth", AUTH_ROLE_PASSWORD), { max: 1 });

    try {
      const effectivePrivilege = await authDatabasePool().query<{ can_update_assets: boolean }>(
        "SELECT has_table_privilege(current_user, 'public.assets', 'UPDATE') AS can_update_assets",
      );
      expect(effectivePrivilege.rows[0]?.can_update_assets).toBe(true);
      const repository = createOrganizationMembershipRepository(authDatabasePool());
      await expect(repository.findMembership({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A }))
        .rejects.toThrow("Authorization database role is not restricted");
    } finally {
      await owner.query("REVOKE installpass_auth_write_test FROM installpass_auth");
      await owner.query("REVOKE UPDATE ON assets FROM installpass_auth_write_test");
      await owner.query("ALTER ROLE installpass_auth NOINHERIT");
      await owner.query("DROP ROLE installpass_auth_write_test");
      await authorizationPool?.end();
      authorizationPool = createDatabasePool(connectionString("installpass_auth", AUTH_ROLE_PASSWORD), { max: 1 });
    }
  });

  it("authenticates only correctly signed, unexpired tokens", async () => {
    const expiredToken = await testTokens().issueToken({
      subjectId: SUBJECT_A,
      organizationId: ORGANIZATION_A,
      issuedAt: Math.floor(Date.now() / 1000) - 120,
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });

    const invalid = await authApp().inject({ method: "GET", url: "/tenant-context", headers: { authorization: "Bearer invalid" } });
    const expired = await authApp().inject({
      method: "GET",
      url: "/tenant-context",
      headers: { authorization: `Bearer ${expiredToken}` },
    });

    expect(invalid.statusCode).toBe(401);
    expect(expired.statusCode).toBe(401);
  });

  it("denies missing and revoked memberships using PostgreSQL authorization data", async () => {
    const missingToken = await testTokens().issueToken({ subjectId: "subject-without-membership" });
    const revokedToken = await testTokens().issueToken({ subjectId: SUBJECT_REVOKED });
    const missing = await authApp().inject({
      method: "GET",
      url: "/tenant-context",
      headers: { authorization: `Bearer ${missingToken}` },
    });
    const revoked = await authApp().inject({
      method: "GET",
      url: "/tenant-context",
      headers: { authorization: `Bearer ${revokedToken}` },
    });

    expect(missing.statusCode).toBe(403);
    expect(revoked.statusCode).toBe(403);
  });

  it("does not let a valid user select an organization without membership", async () => {
    const token = await testTokens().issueToken({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_B });
    const response = await authApp().inject({
      method: "GET",
      url: "/tenant-context",
      headers: { authorization: `Bearer ${token}`, "x-organization-id": ORGANIZATION_A },
    });

    expect(response.statusCode).toBe(403);
  });

  it("ignores a spoofed organization header and denies cross-tenant passport reads", async () => {
    const token = await testTokens().issueToken({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A });
    const headers = {
      authorization: `Bearer ${token}`,
      "x-organization-id": ORGANIZATION_B,
    };
    const context = await authApp().inject({ method: "GET", url: "/tenant-context", headers });
    const ownPassport = await authApp().inject({
      method: "GET",
      url: `/tenant/passports/${PASSPORT_A}`,
      headers,
    });
    const otherTenantPassport = await authApp().inject({
      method: "GET",
      url: `/tenant/passports/${PASSPORT_B}`,
      headers,
    });

    expect(context.statusCode).toBe(200);
    expect(context.json()).toEqual({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A, role: "admin" });
    expect(ownPassport.statusCode).toBe(200);
    expect(ownPassport.json()).toMatchObject({ id: PASSPORT_A, organization_id: ORGANIZATION_A });
    expect(otherTenantPassport.statusCode).toBe(404);
  });

  it("clears organization and subject authorization context after every pooled transaction", async () => {
    const repository = createOrganizationMembershipRepository(authDatabasePool());
    await expect(repository.findMembership({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A }))
      .resolves.toMatchObject({ role: "admin", status: "active" });
    await expect(repository.findMembership({ subjectId: SUBJECT_B, organizationId: ORGANIZATION_A }))
      .resolves.toBeNull();

    const after = await authDatabasePool().query(`
      SELECT NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id,
             NULLIF(current_setting('app.subject_id', true), '') AS subject_id
    `);
    expect(after.rows[0]).toEqual({ tenant_id: null, subject_id: null });
  });

  it("clears authorization context after rollback and reuses the same connection for another tenant", async () => {
    let failedTransactionPid: number | undefined;
    const pool = authDatabasePool();
    await expect(withMembershipAuthorizationTransaction(
      pool,
      { organizationId: ORGANIZATION_A, subjectId: SUBJECT_A },
      async (client) => {
        const context = await client.query<{
          pid: number;
          tenant_id: string | null;
          subject_id: string | null;
        }>(`
          SELECT pg_backend_pid() AS pid,
                 current_setting('app.tenant_id', true) AS tenant_id,
                 current_setting('app.subject_id', true) AS subject_id
        `);
        failedTransactionPid = context.rows[0]?.pid;
        expect(context.rows[0]).toMatchObject({ tenant_id: ORGANIZATION_A, subject_id: SUBJECT_A });
        throw new Error("force membership transaction rollback");
      },
    )).rejects.toThrow("force membership transaction rollback");

    const afterRollback = await pool.query<{
      pid: number;
      tenant_id: string | null;
      subject_id: string | null;
    }>(`
      SELECT pg_backend_pid() AS pid,
             NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id,
             NULLIF(current_setting('app.subject_id', true), '') AS subject_id
    `);
    expect(afterRollback.rows[0]).toEqual({
      pid: failedTransactionPid,
      tenant_id: null,
      subject_id: null,
    });

    const nextTenant = await withMembershipAuthorizationTransaction(
      pool,
      { organizationId: ORGANIZATION_B, subjectId: SUBJECT_B },
      async (client) => {
        const context = await client.query<{
          pid: number;
          tenant_id: string | null;
          subject_id: string | null;
        }>(`
          SELECT pg_backend_pid() AS pid,
                 current_setting('app.tenant_id', true) AS tenant_id,
                 current_setting('app.subject_id', true) AS subject_id
        `);
        const memberships = await client.query<{ subject_id: string }>(
          "SELECT subject_id FROM organization_memberships ORDER BY subject_id",
        );
        return { context: context.rows[0], subjects: memberships.rows.map((row) => row.subject_id) };
      },
    );
    expect(nextTenant.context).toEqual({
      pid: failedTransactionPid,
      tenant_id: ORGANIZATION_B,
      subject_id: SUBJECT_B,
    });
    expect(nextTenant.subjects).toEqual([SUBJECT_B]);
  });

  it("Organization A reads only its passports", async () => {
    const result = await withTenantTransaction(applicationPool(), tenantA, (client) =>
      client.query("SELECT id, organization_id FROM passports ORDER BY id"),
    );

    expect(result.rows.map((row) => row.id)).toEqual([PASSPORT_A]);
    expect(result.rows.every((row) => row.organization_id === ORGANIZATION_A)).toBe(true);
  });

  it("Organization A cannot update or delete Organization B's assets", async () => {
    const outcomes = await withTenantTransaction(applicationPool(), tenantA, async (client) => {
      const update = await client.query("UPDATE assets SET name = 'changed by A' WHERE id = $1", [ASSET_B]);
      const deletion = await client.query("DELETE FROM assets WHERE id = $1", [ASSET_B]);
      return { updated: update.rowCount, deleted: deletion.rowCount };
    });

    expect(outcomes).toEqual({ updated: 0, deleted: 0 });
    const ownerView = await ownerPool?.query("SELECT name FROM assets WHERE id = $1", [ASSET_B]);
    expect(ownerView?.rows[0]?.name).toBe("Asset B");
  });

  it("Organization A cannot read Organization B's documents or evidence", async () => {
    const visible = await withTenantTransaction(applicationPool(), tenantA, async (client) => {
      const documents = await client.query("SELECT id FROM documents ORDER BY id");
      const evidence = await client.query("SELECT id FROM evidence ORDER BY id");
      return { documents: documents.rows.map((row) => row.id), evidence: evidence.rows.map((row) => row.id) };
    });

    expect(visible).toEqual({ documents: [DOCUMENT_A], evidence: [EVIDENCE_A] });
  });

  it("fails closed for a database query with no tenant context", async () => {
    const result = await applicationPool().query("SELECT id FROM passports");
    expect(result.rows).toEqual([]);
  });

  it("rejects missing and malformed application tenant contexts before querying", async () => {
    const before = applicationPool().totalCount;
    await expect(
      withTenantTransaction(applicationPool(), undefined as unknown as TenantContext, async () => "unreachable"),
    ).rejects.toBeInstanceOf(TenantContextError);
    await expect(
      withTenantTransaction(
        applicationPool(),
        { organizationId: "not-a-uuid" } as TenantContext,
        async () => "unreachable",
      ),
    ).rejects.toBeInstanceOf(TenantContextError);
    expect(applicationPool().totalCount).toBe(before);
  });

  it("rejects an invalid tenant GUC at the RLS policy boundary", async () => {
    const client = await applicationPool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', 'not-a-uuid', true)");
      await expect(client.query("SELECT id FROM passports")).rejects.toMatchObject({ code: "22P02" });
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("prevents cross-tenant inserts through WITH CHECK policies", async () => {
    await expect(
      withTenantTransaction(applicationPool(), tenantA, (client) =>
        client.query("INSERT INTO assets (id, organization_id, name) VALUES ($1, $2, $3)", [
          "b0000000-0000-4000-8000-00000000000b",
          ORGANIZATION_B,
          "forged asset",
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("does not leak tenant context through a single-connection pool", async () => {
    const pool = createDatabasePool(connectionString("installpass_app", APP_ROLE_PASSWORD), { max: 1 });
    try {
      const first = await withTenantTransaction(pool, tenantA, async (client) => {
        const result = await client.query("SELECT pg_backend_pid() AS pid, current_setting('app.tenant_id') AS tenant_id");
        const passports = await client.query("SELECT id FROM passports ORDER BY id");
        return { pid: result.rows[0]?.pid, tenantId: result.rows[0]?.tenant_id, ids: passports.rows.map((row) => row.id) };
      });
      const afterCommit = await pool.query(
        "SELECT pg_backend_pid() AS pid, NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id",
      );
      await expect(
        withTenantTransaction(pool, tenantA, async () => {
          throw new Error("force rollback");
        }),
      ).rejects.toThrow("force rollback");
      const afterRollback = await pool.query(
        "SELECT NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id",
      );
      const second = await withTenantTransaction(pool, tenantB, async (client) => {
        const result = await client.query("SELECT current_setting('app.tenant_id') AS tenant_id");
        const passports = await client.query("SELECT id FROM passports ORDER BY id");
        return { tenantId: result.rows[0]?.tenant_id, ids: passports.rows.map((row) => row.id) };
      });

      expect(first.ids).toEqual([PASSPORT_A]);
      expect(first.tenantId).toBe(ORGANIZATION_A);
      expect(afterCommit.rows[0]?.pid).toBe(first.pid);
      expect(afterCommit.rows[0]?.tenant_id).toBeNull();
      expect(afterRollback.rows[0]?.tenant_id).toBeNull();
      expect(second).toEqual({ tenantId: ORGANIZATION_B, ids: [PASSPORT_B] });
    } finally {
      await pool.end();
    }
  });

  it("rolls back a failed authenticated API transaction and safely reuses its restricted connection", async () => {
    const pool = createDatabasePool(connectionString("installpass_app", APP_ROLE_PASSWORD), { max: 1 });
    const app = createTenantApiTestApp(
      testTokens().verifier,
      createOrganizationMembershipRepository(authDatabasePool()),
      pool,
    );
    try {
      const tokenA = await testTokens().issueToken({ subjectId: SUBJECT_A, organizationId: ORGANIZATION_A });
      const failed = await app.inject({
        method: "GET",
        url: "/test/tenant/rollback",
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(failed.statusCode).toBe(500);

      const afterRollback = await pool.query<{
        pid: number;
        tenant_id: string | null;
      }>(`
        SELECT pg_backend_pid() AS pid,
               NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id
      `);
      expect(afterRollback.rows[0]?.tenant_id).toBeNull();

      const tokenB = await testTokens().issueToken({ subjectId: SUBJECT_B, organizationId: ORGANIZATION_B });
      const tenantBPassport = await app.inject({
        method: "GET",
        url: `/tenant/passports/${PASSPORT_B}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(tenantBPassport.statusCode).toBe(200);
      expect(tenantBPassport.json()).toMatchObject({ id: PASSPORT_B, organization_id: ORGANIZATION_B });

      const afterNextRequest = await pool.query<{
        pid: number;
        tenant_id: string | null;
      }>(`
        SELECT pg_backend_pid() AS pid,
               NULLIF(current_setting('app.tenant_id', true), '') AS tenant_id
      `);
      expect(afterNextRequest.rows[0]).toEqual({
        pid: afterRollback.rows[0]?.pid,
        tenant_id: null,
      });
    } finally {
      await app.close();
      await pool.end();
    }
  });

  it("enforces immutable lifecycle events for the application role", async () => {
    const permissions = await applicationPool().query(`
      SELECT has_table_privilege(current_user, 'lifecycle_events', 'UPDATE') AS can_update,
             has_table_privilege(current_user, 'lifecycle_events', 'DELETE') AS can_delete
    `);
    expect(permissions.rows[0]).toEqual({ can_update: false, can_delete: false });

    await expect(
      withTenantTransaction(applicationPool(), tenantA, (client) =>
        client.query("UPDATE lifecycle_events SET event_type = 'changed' WHERE id = $1", [LIFECYCLE_EVENT_A]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withTenantTransaction(applicationPool(), tenantA, (client) =>
        client.query("DELETE FROM lifecycle_events WHERE id = $1", [LIFECYCLE_EVENT_A]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("enforces the temporal relationship validity check", async () => {
    await expect(
      withTenantTransaction(applicationPool(), tenantA, (client) =>
        client.query(
          "INSERT INTO relationships (id, organization_id, subject_id, related_subject_id, valid_from, valid_to) VALUES ($1, $2, $3, $4, $5, $6)",
          [
            "c0000000-0000-4000-8000-00000000000c",
            ORGANIZATION_A,
            "IP-SYS-TEST-A",
            "IP-AST-TEST-A",
            "2026-01-02T00:00:00Z",
            "2026-01-01T00:00:00Z",
          ],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
