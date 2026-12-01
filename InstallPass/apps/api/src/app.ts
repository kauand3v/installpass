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