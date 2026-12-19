import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const migrationDirectory = new URL("../packages/db/migrations/", import.meta.url);
const environmentFile = fileURLToPath(new URL("../.env", import.meta.url));

export async function applyMigrations(pool, directory = migrationDirectory) {
  const client = await pool.connect();
  const applied = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS installpass_schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(directory))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
      .sort();

    for (const name of files) {
      const previous = await client.query(
        "SELECT 1 FROM installpass_schema_migrations WHERE name = $1",
        [name],
      );
      if (previous.rowCount) continue;

      const sql = await readFile(new URL(name, directory), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO installpass_schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        applied.push(name);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    client.release();
  }

  return applied;
}

async function main() {
  if (existsSync(environmentFile)) process.loadEnvFile(environmentFile);

  const connectionString = process.env.MIGRATION_DATABASE_URL;
  if (!connectionString) {
    throw new Error("MIGRATION_DATABASE_URL is required; migrations must not run with the application role");
  }

  const requireFromDatabasePackage = createRequire(new URL("../packages/db/package.json", import.meta.url));
  const { Pool } = requireFromDatabasePackage("pg");
  const pool = new Pool({ connectionString });
  try {
    const applied = await applyMigrations(pool);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  } finally {
    await pool.end();
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : undefined;
if (invokedPath === import.meta.url) await main();
