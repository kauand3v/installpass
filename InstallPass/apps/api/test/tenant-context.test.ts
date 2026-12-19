import Fastify from "fastify";
import { createDatabasePool, TenantContextError } from "@installpass/db";
import { generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { isActionAllowed, requireAuthorizationAction, type AuthorizationAction } from "../src/core/auth/authorization.js";
import type {
  MembershipRole,
  OrganizationMembership,
  OrganizationMembershipRepository,
} from "../src/core/auth/membership-repository.js";
import {
  AuthConfigurationError,
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
  createOidcTokenVerifier,
} from "../src/core/auth/oidc-token-verifier.js";
import {
  isTrustedTenantAuthorization,
  registerTenantContext,
  withTrustedTenantTransaction,
  type TrustedTenantContext,
} from "../src/core/tenancy/tenant-context.js";
import { createTestTokenTools } from "./auth-test-helpers.js";

const ORGANIZATION_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function authorizationApp(
  tokenVerifier: Awaited<ReturnType<typeof createTestTokenTools>>["verifier"],
  membership: OrganizationMembership | null,
) {
  const app = Fastify();
  const memberships: OrganizationMembershipRepository = {
    async findMembership() {
      return membership;
    },
  };
  registerTenantContext(app, { tokenVerifier, memberships });
  for (const action of ["read", "create", "update", "delete", "admin"] as const) {
    app.get(`/actions/${action}`, { preHandler: requireAuthorizationAction(action) }, async () => ({ allowed: true }));
  }
  return app;
}

describe("RFC 9068 access-token verification and tenant authorization", () => {
  it("accepts only a signed RS256 access token and derives identity from verified claims", async () => {
    const tokens = await createTestTokenTools();
    const token = await tokens.issueToken({
      subjectId: "verified-subject",
      organizationId: ORGANIZATION_A,
    });

    await expect(tokens.verifier.verify(token)).resolves.toEqual({
      subjectId: "verified-subject",
      organizationId: ORGANIZATION_A,
    });
  });

  it("rejects malformed, incorrectly signed, expired and over-age tokens", async () => {
    const tokens = await createTestTokenTools();
    const otherKeys = await generateKeyPair("RS256", { modulusLength: 2048 });
    const now = Math.floor(Date.now() / 1000);
    const badSignature = await tokens.issueToken({ signingKey: otherKeys.privateKey });
    const expired = await tokens.issueToken({ issuedAt: now - 120, expiresAt: now - 60 });
    const overAge = await tokens.issueToken({ issuedAt: now - 16 * 60 });

    for (const token of ["not-a-jwt", badSignature, expired, overAge]) {
      await expect(tokens.verifier.verify(token)).rejects.toBeInstanceOf(InvalidAccessTokenError);
    }
  });

  it("rejects ID-token-like and generic JWT types before JWKS resolution", async () => {
    const tokens = await createTestTokenTools();
    const genericJwt = await tokens.issueToken({ type: "JWT" });
    const idTokenLike = await tokens.issueToken({ type: "id+jwt" });

    for (const token of [genericJwt, idTokenLike]) {
      await expect(tokens.verifier.verify(token)).rejects.toBeInstanceOf(InvalidAccessTokenError);
    }
  });

  it("accepts the RFC 9068 application media type and rejects unsupported algorithms", async () => {
    const tokens = await createTestTokenTools();
    const applicationType = await tokens.issueToken({ type: "application/at+jwt" });
    const hmacToken = await tokens.issueToken({
      algorithm: "HS256",
      signingKey: new TextEncoder().encode("test-only-invalid-algorithm-secret"),
    });

    await expect(tokens.verifier.verify(applicationType)).resolves.toMatchObject({ subjectId: "subject-a" });
    await expect(tokens.verifier.verify(hmacToken)).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it("requires the explicit profile, standard claims, client allowlist and provider organization mapping", async () => {
    const tokens = await createTestTokenTools();
    const missingSubject = await tokens.issueToken({ includeSubject: false });
    const missingIssuer = await tokens.issueToken({ includeIssuer: false });
    const missingAudience = await tokens.issueToken({ includeAudience: false });
    const missingExpiry = await tokens.issueToken({ includeExpiration: false });
    const missingIssuedAt = await tokens.issueToken({ includeIssuedAt: false });
    const missingJwtId = await tokens.issueToken({ includeJwtId: false });
    const missingClient = await tokens.issueToken({ includeClientId: false });
    const missingOrganization = await tokens.issueToken({ includeOrganization: false });
    const wrongOrganizationMapping = await tokens.issueToken({ organizationClaim: "customer_org" });
    const wrongClient = await tokens.issueToken({ clientId: "another-client" });

    for (const token of [
      missingSubject,
      missingIssuer,
      missingAudience,
      missingExpiry,
      missingIssuedAt,
      missingJwtId,
      missingClient,
      missingOrganization,
      wrongOrganizationMapping,
      wrongClient,
    ]) {
      await expect(tokens.verifier.verify(token)).rejects.toBeInstanceOf(InvalidAccessTokenError);
    }

    expect(() => createOidcTokenVerifier({
      issuer: "https://issuer.installpass.test/",
      audience: "installpass-api-test",
      allowedClientIds: ["installpass-test-client"],
      organizationClaim: "org_id",
      keyResolver: async () => tokens.privateKey,
    })).toThrow(AuthConfigurationError);
    expect(() => createOidcTokenVerifier({
      profile: "generic-oidc-jwt",
      issuer: "https://issuer.installpass.test/",
      audience: "installpass-api-test",
      allowedClientIds: ["installpass-test-client"],
      organizationClaim: "org_id",
      keyResolver: async () => tokens.privateKey,
    })).toThrow(AuthConfigurationError);
  });

  it("rejects wrong issuer, audience, organization mapping and empty JWT identifiers", async () => {
    const tokens = await createTestTokenTools();
    const wrongIssuer = await tokens.issueToken({ issuer: "https://attacker.example/" });
    const wrongAudience = await tokens.issueToken({ audience: "another-api" });
    const malformedOrganization = await tokens.issueToken({ organizationId: "organization-from-client" });
    const emptyJwtId = await tokens.issueToken({ jwtId: " " });

    for (const token of [wrongIssuer, wrongAudience, malformedOrganization, emptyJwtId]) {
      await expect(tokens.verifier.verify(token)).rejects.toBeInstanceOf(InvalidAccessTokenError);
    }
  });

  it("does not create tenant context for missing, revoked or unknown-role memberships", async () => {
    const tokens = await createTestTokenTools();
    const missingApp = authorizationApp(tokens.verifier, null);
    const revokedApp = authorizationApp(tokens.verifier, { role: "member", status: "revoked" });
    const unknownRoleApp = authorizationApp(tokens.verifier, {
      role: "unexpected" as MembershipRole,
      status: "active",
    });
    const token = await tokens.issueToken();

    const missing = await missingApp.inject({ method: "GET", url: "/actions/read", headers: { authorization: `Bearer ${token}` } });
    const revoked = await revokedApp.inject({ method: "GET", url: "/actions/read", headers: { authorization: `Bearer ${token}` } });
    const unknown = await unknownRoleApp.inject({ method: "GET", url: "/actions/read", headers: { authorization: `Bearer ${token}` } });

    expect(missing.statusCode).toBe(403);
    expect(revoked.statusCode).toBe(403);
    expect(unknown.statusCode).toBe(403);
    await missingApp.close();
    await revokedApp.close();
    await unknownRoleApp.close();
  });

  it("returns an infrastructure response for JWKS failure without exposing internal details", async () => {
    const tokens = await createTestTokenTools();
    const app = Fastify();
    const memberships: OrganizationMembershipRepository = { async findMembership() { return null; } };
    const verifier = {
      async verify(): Promise<never> {
        throw new IdentityProviderUnavailableError("jwks_timeout");
      },
    };
    registerTenantContext(app, { tokenVerifier: verifier, memberships });
    app.get("/protected", async () => ({ reached: true }));
    const token = await tokens.issueToken();

    const response = await app.inject({ method: "GET", url: "/protected", headers: { authorization: `Bearer ${token}` } });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: "authentication_unavailable" });
    await app.close();
  });

  it("fails closed when authentication configuration is unavailable", async () => {
    const app = Fastify();
    registerTenantContext(app, undefined);
    app.get("/tenant", async () => ({ reached: true }));

    const response = await app.inject({ method: "GET", url: "/tenant" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: "authentication_unavailable" });
    await app.close();
  });

  it("keeps only GET /health public when authentication is unavailable", async () => {
    const app = Fastify();
    registerTenantContext(app, undefined);
    app.get("/health", async () => ({ status: "ok" }));

    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("applies the proposed role-to-action policy with default deny", async () => {
    expect(isActionAllowed("owner", "admin")).toBe(true);
    expect(isActionAllowed("admin", "create")).toBe(true);
    expect(isActionAllowed("member", "read")).toBe(true);
    expect(isActionAllowed("viewer", "read")).toBe(true);
    expect(isActionAllowed("viewer", "update")).toBe(false);
    expect(isActionAllowed("member", "delete")).toBe(false);
    expect(isActionAllowed("admin", "admin")).toBe(false);
    expect(isActionAllowed("unknown-role", "read")).toBe(false);
    expect(isActionAllowed("owner", "unknown-action")).toBe(false);
  });

  it("enforces read, write and administrative permissions after active membership", async () => {
    const tokens = await createTestTokenTools();
    const cases: ReadonlyArray<{
      role: MembershipRole;
      allowed: readonly AuthorizationAction[];
      denied: readonly AuthorizationAction[];
    }> = [
      { role: "owner", allowed: ["read", "create", "update", "delete", "admin"], denied: [] },
      { role: "admin", allowed: ["read", "create", "update", "delete"], denied: ["admin"] },
      { role: "member", allowed: ["read"], denied: ["create", "update", "delete", "admin"] },
      { role: "viewer", allowed: ["read"], denied: ["create", "update", "delete", "admin"] },
    ];

    for (const { role, allowed, denied } of cases) {
      const app = authorizationApp(tokens.verifier, { role, status: "active" });
      const token = await tokens.issueToken();
      for (const action of allowed) {
        const response = await app.inject({ method: "GET", url: `/actions/${action}`, headers: { authorization: `Bearer ${token}` } });
        expect(response.statusCode, `${role} should perform ${action}`).toBe(200);
      }
      for (const action of denied) {
        const response = await app.inject({ method: "GET", url: `/actions/${action}`, headers: { authorization: `Bearer ${token}` } });
        expect(response.statusCode, `${role} should not perform ${action}`).toBe(403);
      }
      await app.close();
    }
  });

  it("rejects a manually constructed tenant context and a guard without trusted context", async () => {
    const pool = createDatabasePool("postgresql://invalid-local-test/unused");
    const forgedContext = Object.freeze({ organizationId: ORGANIZATION_A }) as TrustedTenantContext;
    const forgedPrincipal = Object.freeze({
      subjectId: "forged",
      organizationId: ORGANIZATION_A,
      membershipRole: "owner",
    });
    expect(isTrustedTenantAuthorization(forgedPrincipal, forgedContext)).toBe(false);
    expect(() => withTrustedTenantTransaction(pool, forgedContext, async () => "unreachable"))
      .toThrow(TenantContextError);

    const app = Fastify();
    registerTenantContext(app, undefined);
    app.get("/health", { preHandler: requireAuthorizationAction("read") }, async () => ({ allowed: true }));
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(401);
    await app.close();
    await pool.end();
  });
});
