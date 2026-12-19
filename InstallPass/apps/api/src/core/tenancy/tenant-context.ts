import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  isValidOrganizationId,
  TenantContextError,
  type Pool,
  type PoolClient,
  type TenantContext,
} from "@installpass/db";
import {
  isMembershipRole,
  type MembershipRole,
  type OrganizationMembershipRepository,
} from "../auth/membership-repository.js";
import {
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
  type AccessTokenVerifier,
  type VerifiedIdentity,
} from "../auth/oidc-token-verifier.js";

declare const trustedPrincipalBrand: unique symbol;
declare const trustedTenantContextBrand: unique symbol;

export interface AuthenticatedPrincipal {
  readonly subjectId: string;
  readonly organizationId: string;
  readonly membershipRole: MembershipRole;
  readonly [trustedPrincipalBrand]: true;
}

export interface TrustedTenantContext extends TenantContext {
  readonly [trustedTenantContextBrand]: true;
}

export interface AuthenticationDependencies {
  readonly tokenVerifier: AccessTokenVerifier;
  readonly memberships: OrganizationMembershipRepository;
}

declare module "fastify" {
  interface FastifyRequest {
    authenticatedPrincipal: AuthenticatedPrincipal | null;
    tenantContext: TrustedTenantContext | null;
  }
}

const trustedPrincipals = new WeakSet<object>();
const trustedTenantContexts = new WeakSet<object>();

function isHealthCheck(request: FastifyRequest): boolean {
  return request.method === "GET" && request.routeOptions.url === "/health";
}

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer ([^\s]+)$/i.exec(header);
  return match?.[1] ?? null;
}

function trustedContextPair(principal: unknown, tenantContext: unknown): boolean {
  return (
    principal !== null &&
    typeof principal === "object" &&
    trustedPrincipals.has(principal) &&
    tenantContext !== null &&
    typeof tenantContext === "object" &&
    trustedTenantContexts.has(tenantContext) &&
    (principal as AuthenticatedPrincipal).organizationId === (tenantContext as TenantContext).organizationId
  );
}

/** True only for the frozen request objects minted after token and membership verification. */
export function isTrustedTenantAuthorization(
  principal: unknown,
  tenantContext: unknown,
): principal is AuthenticatedPrincipal {
  return trustedContextPair(principal, tenantContext);
}

/** Low-level tenant query entry point for API handlers; rejects contexts not minted by auth middleware. */
export function withTrustedTenantTransaction<T>(
  pool: Pool,
  tenantContext: TrustedTenantContext | null | undefined,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!tenantContext || !trustedTenantContexts.has(tenantContext)) {
    throw new TenantContextError();
  }
  if (!isValidOrganizationId(tenantContext.organizationId)) throw new TenantContextError();

  return (async () => {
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
  })();
}

async function requireAuthenticatedTenant(
  request: FastifyRequest,
  reply: FastifyReply,
  dependencies: AuthenticationDependencies | undefined,
): Promise<void | FastifyReply> {
  if (isHealthCheck(request)) return;
  if (!dependencies) {
    return reply.code(503).send({ error: "authentication_unavailable" });
  }

  const token = bearerToken(request.headers.authorization);
  if (token === null) return reply.code(401).send({ error: "unauthorized" });

  let identity: VerifiedIdentity;
  try {
    identity = await dependencies.tokenVerifier.verify(token);
  } catch (error) {
    if (error instanceof InvalidAccessTokenError) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    request.log.error(
      {
        requestId: request.id,
        failure: error instanceof IdentityProviderUnavailableError ? error.kind : "token_verifier_failure",
      },
      "identity verification unavailable",
    );
    return reply.code(503).send({ error: "authentication_unavailable" });
  }

  let membership;
  try {
    membership = await dependencies.memberships.findMembership(identity);
  } catch {
    request.log.error(
      { requestId: request.id, failure: "membership_lookup_failed" },
      "organization membership authorization unavailable",
    );
    return reply.code(503).send({ error: "authorization_unavailable" });
  }

  if (!membership || membership.status !== "active" || !isMembershipRole(membership.role)) {
    return reply.code(403).send({ error: "forbidden" });
  }

  const principal = Object.freeze({
    subjectId: identity.subjectId,
    organizationId: identity.organizationId,
    membershipRole: membership.role,
  }) as AuthenticatedPrincipal;
  const tenantContext = Object.freeze({ organizationId: identity.organizationId }) as TrustedTenantContext;
  trustedPrincipals.add(principal);
  trustedTenantContexts.add(tenantContext);

  request.authenticatedPrincipal = principal;
  request.tenantContext = tenantContext;
}

/** Runs onRequest before route handlers, protecting all routes except GET /health. */
export function registerTenantContext(
  app: FastifyInstance,
  dependencies: AuthenticationDependencies | undefined,
): void {
  app.decorateRequest("authenticatedPrincipal", null);
  app.decorateRequest("tenantContext", null);
  app.addHook("onRequest", (request, reply) => requireAuthenticatedTenant(request, reply, dependencies));
}
