import {
  createDatabasePool,
  type Pool,
  type PoolClient,
} from "@installpass/db";
import { closeAuthorizationPool } from "./authorization-pool.js";
import {
  withTrustedTenantTransaction,
  type TrustedTenantContext,
} from "../tenancy/tenant-context.js";

let pool: Pool | undefined;

function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for database access");
  }
  pool ??= createDatabasePool(connectionString);
  return pool;
}

export function withTenantDatabase<T>(
  tenantContext: TrustedTenantContext,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withTrustedTenantTransaction(getPool(), tenantContext, operation);
}

export async function closeDatabasePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
  await closeAuthorizationPool();
}
