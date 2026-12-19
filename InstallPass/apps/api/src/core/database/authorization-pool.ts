import { createDatabasePool, type Pool } from "@installpass/db";

let pool: Pool | undefined;

export function getAuthorizationPool(): Pool {
  const connectionString = process.env.AUTHORIZATION_DATABASE_URL;
  if (!connectionString) {
    throw new Error("AUTHORIZATION_DATABASE_URL is required for membership authorization");
  }

  const appConnectionString = process.env.DATABASE_URL;
  if (appConnectionString) {
    try {
      const appUser = new URL(appConnectionString).username;
      const authorizationUser = new URL(connectionString).username;
      if (!authorizationUser || authorizationUser === appUser) {
        throw new Error("AUTHORIZATION_DATABASE_URL must use a separate database role");
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("separate database role")) throw error;
      throw new Error("DATABASE_URL and AUTHORIZATION_DATABASE_URL must be valid PostgreSQL URLs");
    }
  }

  pool ??= createDatabasePool(connectionString, { max: 5 });
  return pool;
}

export async function closeAuthorizationPool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
