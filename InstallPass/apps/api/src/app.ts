import Fastify from "fastify";
import { authenticationFromEnvironment } from "./core/auth/environment.js";
import { closeDatabasePool } from "./core/database/pool.js";
import {
  registerTenantContext,
  type AuthenticationDependencies,
} from "./core/tenancy/tenant-context.js";

export interface BuildAppOptions {
  readonly authentication?: AuthenticationDependencies;
}

export function buildApp(options: BuildAppOptions = {}) {
  const app = Fastify();
  const authentication = options.authentication ?? authenticationFromEnvironment();
  registerTenantContext(app, authentication);
  app.get("/health", async () => ({ status: "ok" }));
  app.addHook("onClose", async () => closeDatabasePool());
  return app;
}
