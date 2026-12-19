import Fastify from "fastify";
import { type Pool } from "@installpass/db";
import type { OrganizationMembershipRepository } from "../src/core/auth/membership-repository.js";
import { requireAuthorizationAction } from "../src/core/auth/authorization.js";
import type { AccessTokenVerifier } from "../src/core/auth/oidc-token-verifier.js";
import { registerTenantContext, withTrustedTenantTransaction } from "../src/core/tenancy/tenant-context.js";

export function createTenantApiTestApp(
  tokenVerifier: AccessTokenVerifier,
  memberships: OrganizationMembershipRepository,
  applicationPool: Pool,
) {
  const app = Fastify();
  registerTenantContext(app, { tokenVerifier, memberships });
  app.get("/tenant-context", async (request) => ({
    subjectId: request.authenticatedPrincipal?.subjectId ?? null,
    organizationId: request.tenantContext?.organizationId ?? null,
    role: request.authenticatedPrincipal?.membershipRole ?? null,
  }));
  app.get<{ Params: { id: string } }>("/tenant/passports/:id", async (request, reply) => {
    const context = request.tenantContext;
    if (!context) return reply.code(401).send({ error: "unauthorized" });
    const result = await withTrustedTenantTransaction(applicationPool, context, (client) =>
      client.query("SELECT id, organization_id FROM passports WHERE id = $1", [request.params.id]),
    );
    const passport = result.rows[0];
    return passport ? passport : reply.code(404).send({ error: "not_found" });
  });
  app.get("/test/tenant/rollback", async (request, reply) => {
    const context = request.tenantContext;
    if (!context) return reply.code(401).send({ error: "unauthorized" });
    return withTrustedTenantTransaction(applicationPool, context, async (client) => {
      await client.query("SELECT current_setting('app.tenant_id', true)");
      throw new Error("forced tenant transaction rollback");
    });
  });
  app.get("/test/actions/read", { preHandler: requireAuthorizationAction("read") }, async () => ({ allowed: true }));
  app.get("/test/actions/create", { preHandler: requireAuthorizationAction("create") }, async () => ({ allowed: true }));
  app.get("/test/actions/update", { preHandler: requireAuthorizationAction("update") }, async () => ({ allowed: true }));
  app.get("/test/actions/delete", { preHandler: requireAuthorizationAction("delete") }, async () => ({ allowed: true }));
  app.get("/test/actions/admin", { preHandler: requireAuthorizationAction("admin") }, async () => ({ allowed: true }));
  return app;
}
