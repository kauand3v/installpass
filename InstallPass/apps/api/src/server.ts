import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.js";

const environmentFile = resolve(process.cwd(), ".env");
if (existsSync(environmentFile)) process.loadEnvFile(environmentFile);

const app = await buildApp();

try {
  await app.listen({ host: "0.0.0.0", port: 3000 });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
