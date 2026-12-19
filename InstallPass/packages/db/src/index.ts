import { Pool } from "pg";
import type { PoolClient, PoolConfig } from "pg";

export type { Pool, PoolClient, PoolConfig } from "pg";

export function createDatabasePool(
  connectionString: string,
  options: Omit<PoolConfig, "connectionString"> = {},
): Pool {
  return new Pool({ ...options, connectionString });
}

export interface TenantContext {
  readonly organizationId: string;
}

export interface MembershipAuthorizationContext extends TenantContext {
  readonly subjectId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class TenantContextError extends Error {
  constructor() {
    super("A valid authorized tenant context is required");
    this.name = "TenantContextError";
  }
}

export function isValidOrganizationId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function organizationIdFromContext(value: unknown): string {
  if (
    value === null ||
    typeof value !== "object" ||
    !("organizationId" in value) ||
    !isValidOrganizationId(value.organizationId)
  ) {
    throw new TenantContextError();
  }

  return value.organizationId;
}

/** Runs a membership lookup with both RLS inputs scoped to this transaction. */
export async function withMembershipAuthorizationTransaction<T>(
  pool: Pool,
  authorizationContext: MembershipAuthorizationContext,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const organizationId = organizationIdFromContext(authorizationContext);
  const subjectId = authorizationContext.subjectId;
  if (typeof subjectId !== "string" || subjectId.trim().length === 0 || subjectId.length > 255) {
    throw new TenantContextError();
  }

  const client = await pool.connect();
  let inTransaction = false;
  let releaseError: Error | undefined;

  try {
    await client.query("BEGIN");
    inTransaction = true;
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [organizationId]);
    await client.query("SELECT set_config('app.subject_id', $1, true)", [subjectId]);

    const result = await operation(client);
    await client.query("COMMIT");
    inTransaction = false;
    return result;
  } catch (error) {
    if (inTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
      }
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
