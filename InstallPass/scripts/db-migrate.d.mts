import type { Pool } from "../packages/db/dist/index.js";

export function applyMigrations(pool: Pool, directory?: URL): Promise<string[]>;
