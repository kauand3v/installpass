import {
  createRemoteJWKSet,
  customFetch,
  decodeProtectedHeader,
  errors as joseErrors,
  jwtVerify,
  type FetchImplementation,
  type JWTVerifyGetKey,
} from "jose";
import { isValidOrganizationId } from "@installpass/db";

export interface VerifiedIdentity {
  readonly subjectId: string;
  readonly organizationId: string;
}

export interface AccessTokenVerifier {
  verify(token: string): Promise<VerifiedIdentity>;
}

export interface OidcTokenVerifierOptions {
  /** Only the explicitly supported RFC 9068 JWT access-token profile is accepted. */
  readonly profile?: string;
  readonly issuer: string;
  readonly audience: string;
  readonly allowedClientIds?: readonly string[];
  /** Provider-specific organization claim mapping. There is intentionally no default. */
  readonly organizationClaim?: string;
  readonly jwksUrl?: string;
  /** Key resolver injection is intended for deterministic tests. */
  readonly keyResolver?: JWTVerifyGetKey;
  /** Deterministic remote-JWKS controls; production defaults are set below. */
  readonly remoteJwksOptions?: {
    readonly timeoutDurationMs?: number;
    readonly cooldownDurationMs?: number;
    readonly cacheMaxAgeMs?: number;
    readonly fetch?: FetchImplementation;
  };
}

export class AuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigurationError";
  }
}

export class InvalidAccessTokenError extends Error {
  constructor() {
    super("Access token verification failed");
    this.name = "InvalidAccessTokenError";
  }
}

export type IdentityProviderFailureKind = "jwks_timeout" | "jwks_fetch_failed";

/** Safe classification only; this error deliberately does not retain provider URL or fetch details. */
export class IdentityProviderUnavailableError extends Error {
  readonly kind: IdentityProviderFailureKind;

  constructor(kind: IdentityProviderFailureKind) {
    super("Identity provider key service is unavailable");
    this.name = "IdentityProviderUnavailableError";
    this.kind = kind;
  }
}

const MAX_TOKEN_LENGTH = 16_384;
const MAX_TOKEN_AGE = "15m";
const MAX_CLOCK_TOLERANCE_SECONDS = 5;
const RFC9068_PROFILE = "rfc9068";
const RFC9068_CLIENT_CLAIM = "client_id";
const RESERVED_ORGANIZATION_CLAIMS = new Set([
  "iss", "sub", "aud", "exp", "nbf", "iat", "jti", RFC9068_CLIENT_CLAIM,
]);

function assertHttpsUrl(value: string, setting: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AuthConfigurationError(`${setting} must be an absolute HTTPS URL`);
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    throw new AuthConfigurationError(`${setting} must be an absolute HTTPS URL without credentials`);
  }
  return url;
}

function isAccessTokenType(value: unknown): value is string {
  return typeof value === "string" && ["at+jwt", "application/at+jwt"].includes(value.toLowerCase());
}

function wrapKeyResolver(resolver: JWTVerifyGetKey): JWTVerifyGetKey {
  return async (header, token) => {
    try {
      return await resolver(header, token);
    } catch (error) {
      if (error instanceof joseErrors.JWKSNoMatchingKey) {
        throw new InvalidAccessTokenError();
      }
      throw new IdentityProviderUnavailableError(
        error instanceof joseErrors.JWKSTimeout ? "jwks_timeout" : "jwks_fetch_failed",
      );
    }
  };
}

export function createOidcTokenVerifier(options: OidcTokenVerifierOptions): AccessTokenVerifier {
  if (options.profile !== RFC9068_PROFILE) {
    throw new AuthConfigurationError("AUTH_TOKEN_PROFILE must explicitly select rfc9068");
  }
  if (options.issuer.trim().length === 0 || options.audience.trim().length === 0) {
    throw new AuthConfigurationError("AUTH_ISSUER and AUTH_AUDIENCE are required");
  }
  assertHttpsUrl(options.issuer, "AUTH_ISSUER");

  const allowedClientIds = new Set(options.allowedClientIds ?? []);
  if (allowedClientIds.size === 0 || [...allowedClientIds].some((clientId) => clientId.trim().length === 0)) {
    throw new AuthConfigurationError("AUTH_ALLOWED_CLIENT_IDS must contain at least one client ID");
  }

  const organizationClaim = options.organizationClaim;
  if (
    !organizationClaim ||
    organizationClaim.trim().length === 0 ||
    organizationClaim.length > 128 ||
    RESERVED_ORGANIZATION_CLAIMS.has(organizationClaim)
  ) {
    throw new AuthConfigurationError("AUTH_ORGANIZATION_CLAIM must explicitly map the provider organization claim");
  }

  let keyResolver = options.keyResolver;
  if (!keyResolver) {
    if (!options.jwksUrl) {
      throw new AuthConfigurationError("AUTH_JWKS_URL is required");
    }
    const remoteOptions = options.remoteJwksOptions;
    const remoteKeySet = createRemoteJWKSet(assertHttpsUrl(options.jwksUrl, "AUTH_JWKS_URL"), {
      timeoutDuration: remoteOptions?.timeoutDurationMs ?? 5_000,
      cooldownDuration: remoteOptions?.cooldownDurationMs ?? 30_000,
      cacheMaxAge: remoteOptions?.cacheMaxAgeMs ?? 300_000,
      ...(remoteOptions?.fetch ? { [customFetch]: remoteOptions.fetch } : {}),
    });
    keyResolver = remoteKeySet;
  }
  const classifiedKeyResolver = wrapKeyResolver(keyResolver);

  return {
    async verify(token: string): Promise<VerifiedIdentity> {
      if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        throw new InvalidAccessTokenError();
      }

      let protectedHeader;
      try {
        protectedHeader = decodeProtectedHeader(token);
      } catch {
        throw new InvalidAccessTokenError();
      }
      // Reject unrelated JWT types and algorithms before allowing them to trigger a JWKS fetch.
      if (protectedHeader.alg !== "RS256" || !isAccessTokenType(protectedHeader.typ)) {
        throw new InvalidAccessTokenError();
      }

      try {
        const { payload, protectedHeader: verifiedHeader } = await jwtVerify(token, classifiedKeyResolver, {
          issuer: options.issuer,
          audience: options.audience,
          algorithms: ["RS256"],
          requiredClaims: [
            "iss",
            "sub",
            "aud",
            "exp",
            "iat",
            "jti",
            RFC9068_CLIENT_CLAIM,
            organizationClaim,
          ],
          maxTokenAge: MAX_TOKEN_AGE,
          clockTolerance: MAX_CLOCK_TOLERANCE_SECONDS,
        });

        const subjectId = payload.sub;
        const organizationId = payload[organizationClaim];
        const clientId = payload[RFC9068_CLIENT_CLAIM];
        const jwtId = payload.jti;
        if (
          !isAccessTokenType(verifiedHeader.typ) ||
          typeof subjectId !== "string" ||
          subjectId.trim().length === 0 ||
          subjectId.length > 255 ||
          typeof jwtId !== "string" ||
          jwtId.trim().length === 0 ||
          jwtId.length > 255 ||
          typeof clientId !== "string" ||
          !allowedClientIds.has(clientId) ||
          !isValidOrganizationId(organizationId)
        ) {
          throw new InvalidAccessTokenError();
        }

        return Object.freeze({ subjectId, organizationId });
      } catch (error) {
        if (error instanceof InvalidAccessTokenError || error instanceof IdentityProviderUnavailableError) {
          throw error;
        }
        throw new InvalidAccessTokenError();
      }
    },
  };
}
