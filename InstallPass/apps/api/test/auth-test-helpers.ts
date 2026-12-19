import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type KeyInput,
} from "jose";
import { createOidcTokenVerifier } from "../src/core/auth/oidc-token-verifier.js";

export const TEST_ISSUER = "https://issuer.installpass.test/";
export const TEST_AUDIENCE = "installpass-api-test";
export const TEST_CLIENT_ID = "installpass-test-client";
export const TEST_ORGANIZATION_CLAIM = "org_id";
const TEST_KEY_ID = "installpass-test-key";

export interface IssueTokenOptions {
  readonly subjectId?: string;
  readonly organizationId?: string;
  readonly issuedAt?: number;
  readonly expiresAt?: number;
  readonly issuer?: string;
  readonly audience?: string;
  readonly clientId?: string;
  readonly jwtId?: string;
  readonly type?: string;
  readonly algorithm?: string;
  readonly keyId?: string;
  readonly organizationClaim?: string;
  readonly signingKey?: KeyInput;
  readonly includeSubject?: boolean;
  readonly includeOrganization?: boolean;
  readonly includeClientId?: boolean;
  readonly includeJwtId?: boolean;
  readonly includeIssuedAt?: boolean;
  readonly includeIssuer?: boolean;
  readonly includeAudience?: boolean;
  readonly includeExpiration?: boolean;
}

export async function createTestTokenTools() {
  const keyPair = await generateKeyPair("RS256", { modulusLength: 2048 });
  const jwk = await exportJWK(keyPair.publicKey);
  jwk.kid = TEST_KEY_ID;
  jwk.alg = "RS256";
  jwk.use = "sig";

  const keyResolver = createLocalJWKSet({ keys: [jwk] });
  const verifier = createOidcTokenVerifier({
    profile: "rfc9068",
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    allowedClientIds: [TEST_CLIENT_ID],
    organizationClaim: TEST_ORGANIZATION_CLAIM,
    keyResolver,
  });

  return {
    verifier,
    publicJwk: jwk,
    privateKey: keyPair.privateKey,
    async issueToken(options: IssueTokenOptions = {}): Promise<string> {
      const now = Math.floor(Date.now() / 1000);
      const organizationClaim = options.organizationClaim ?? TEST_ORGANIZATION_CLAIM;
      const claims: Record<string, string> = {};
      if (options.includeOrganization !== false) {
        claims[organizationClaim] = options.organizationId ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      }
      if (options.includeClientId !== false) {
        claims.client_id = options.clientId ?? TEST_CLIENT_ID;
      }
      if (options.includeJwtId !== false) {
        claims.jti = options.jwtId ?? "installpass-test-jti";
      }

      const token = new SignJWT(claims)
        .setProtectedHeader({
          alg: options.algorithm ?? "RS256",
          typ: options.type ?? "at+jwt",
          kid: options.keyId ?? TEST_KEY_ID,
        });
      if (options.includeIssuer !== false) token.setIssuer(options.issuer ?? TEST_ISSUER);
      if (options.includeAudience !== false) token.setAudience(options.audience ?? TEST_AUDIENCE);
      if (options.includeSubject !== false) token.setSubject(options.subjectId ?? "subject-a");
      if (options.includeIssuedAt !== false) token.setIssuedAt(options.issuedAt ?? now);
      if (options.includeExpiration !== false) token.setExpirationTime(options.expiresAt ?? now + 600);
      return token.sign(options.signingKey ?? keyPair.privateKey);
    },
  };
}
