import {
  isValidOrganizationId,
  TenantContextError,
  type Pool,
  type PoolClient,
  type TenantContext,
} from "../../packages/db/src/index.js";

/** Raw tenant context is deliberately confined to integration tests that exercise PostgreSQL RLS. */
export async function withTenantTransactionForRlsTest<T>(
  pool: Pool,
  tenantContext: TenantContext | undefined,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!tenantContext || !isValidOrganizationId(tenantContext.organizationId)) {
    throw new TenantContextError();
  }

  const client = await pool.connect();
  let inTransaction = false;
  let releaseError: Error | undefined;
  try {
    await client.query("BEGIN");
    inTransaction = true;
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantContext.organizationId]);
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
