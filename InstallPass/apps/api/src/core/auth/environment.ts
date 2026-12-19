import { getAuthorizationPool } from "../database/authorization-pool.js";
import { createOrganizationMembershipRepository } from "./membership-repository.js";
import { createOidcTokenVerifier } from "./oidc-token-verifier.js";
import type { AuthenticationDependencies } from "../tenancy/tenant-context.js";

export function authenticationFromEnvironment(): AuthenticationDependencies | undefined {
  const profile = process.env.AUTH_TOKEN_PROFILE;
  const issuer = process.env.AUTH_ISSUER;
  const audience = process.env.AUTH_AUDIENCE;
  const jwksUrl = process.env.AUTH_JWKS_URL;
  const organizationClaim = process.env.AUTH_ORGANIZATION_CLAIM;
  const allowedClientIds = process.env.AUTH_ALLOWED_CLIENT_IDS;
  const authorizationDatabaseUrl = process.env.AUTHORIZATION_DATABASE_URL;

  if (
    !profile ||
    !issuer ||
    !audience ||
    !jwksUrl ||
    !organizationClaim ||
    !allowedClientIds ||
    !authorizationDatabaseUrl
  ) return undefined;

  return {
    tokenVerifier: createOidcTokenVerifier({
      profile,
      issuer,
      audience,
      jwksUrl,
      organizationClaim,
      allowedClientIds: allowedClientIds.split(",").map((clientId) => clientId.trim()),
    }),
    memberships: createOrganizationMembershipRepository(getAuthorizationPool()),
  };
}
