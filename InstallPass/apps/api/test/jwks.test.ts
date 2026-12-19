import { exportJWK, generateKeyPair, type FetchImplementation, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import {
  createOidcTokenVerifier,
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from "../src/core/auth/oidc-token-verifier.js";
import {
  TEST_AUDIENCE,
  TEST_ISSUER,
  TEST_ORGANIZATION_CLAIM,
  createTestTokenTools,
} from "./auth-test-helpers.js";

interface TestJwks {
  readonly keys: readonly JWK[];
}

function remoteVerifier(
  fetch: FetchImplementation,
  remoteJwksOptions: {
    readonly timeoutDurationMs?: number;
    readonly cooldownDurationMs?: number;
    readonly cacheMaxAgeMs?: number;
  } = {},
) {
  return createOidcTokenVerifier({
    profile: "rfc9068",
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    allowedClientIds: ["installpass-test-client"],
    organizationClaim: TEST_ORGANIZATION_CLAIM,
    jwksUrl: "https://keys.installpass.test/jwks",
    remoteJwksOptions: { fetch, ...remoteJwksOptions },
  });
}

function jwksResponse(jwks: TestJwks): Response {
  return new Response(JSON.stringify(jwks), {
    status: 200,
    headers: { "content-type": "application/jwk-set+json" },
  });
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

describe("JOSE v6.3.1 remote JWKS behavior", () => {
  it("fetches the initial signing key and verifies a valid access token", async () => {
    const tokens = await createTestTokenTools();
    let fetchCount = 0;
    const verifier = remoteVerifier(async () => {
      fetchCount += 1;
      return jwksResponse({ keys: [tokens.publicJwk] });
    });
    const token = await tokens.issueToken();

    await expect(verifier.verify(token)).resolves.toMatchObject({ subjectId: "subject-a" });
    expect(fetchCount).toBe(1);
  });

  it("refreshes a fresh cache for a new kid and accepts the rotated key", async () => {
    const tokens = await createTestTokenTools();
    const rotatedPair = await generateKeyPair("RS256", { modulusLength: 2048 });
    const rotatedJwk = await exportJWK(rotatedPair.publicKey);
    rotatedJwk.kid = "installpass-rotated-key";
    rotatedJwk.alg = "RS256";
    rotatedJwk.use = "sig";
    let currentKeys: readonly JWK[] = [tokens.publicJwk];
    let fetchCount = 0;
    const verifier = remoteVerifier(async () => {
      fetchCount += 1;
      return jwksResponse({ keys: currentKeys });
    }, { cooldownDurationMs: 0, cacheMaxAgeMs: 300_000 });

    await verifier.verify(await tokens.issueToken());
    currentKeys = [rotatedJwk];
    const rotatedToken = await tokens.issueToken({
      signingKey: rotatedPair.privateKey,
      keyId: "installpass-rotated-key",
    });

    await expect(verifier.verify(rotatedToken)).resolves.toMatchObject({ subjectId: "subject-a" });
    expect(fetchCount).toBe(2);
  });

  it("uses cached keys until stale, then refreshes and rejects a removed key", async () => {
    const tokens = await createTestTokenTools();
    let currentKeys: readonly JWK[] = [tokens.publicJwk];
    let fetchCount = 0;
    const verifier = remoteVerifier(async () => {
      fetchCount += 1;
      return jwksResponse({ keys: currentKeys });
    }, { cooldownDurationMs: 1_000, cacheMaxAgeMs: 500 });
    const token = await tokens.issueToken();

    await verifier.verify(token);
    currentKeys = [];
    await expect(verifier.verify(token)).resolves.toMatchObject({ subjectId: "subject-a" });
    expect(fetchCount).toBe(1);

    await wait(550);
    await expect(verifier.verify(token)).rejects.toBeInstanceOf(InvalidAccessTokenError);
    expect(fetchCount).toBe(2);
  });

  it("classifies an unknown kid from a successfully fetched JWKS as an authentication failure", async () => {
    const tokens = await createTestTokenTools();
    const verifier = remoteVerifier(async () => jwksResponse({ keys: [tokens.publicJwk] }), {
      cooldownDurationMs: 0,
    });
    const unknownKid = await tokens.issueToken({ keyId: "not-in-jwks" });

    await expect(verifier.verify(unknownKid)).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it("classifies a JWKS timeout as provider infrastructure failure", async () => {
    const tokens = await createTestTokenTools();
    const timeoutFetch: FetchImplementation = async (_url, options) => new Promise<Response>((_resolve, reject) => {
      const timeout = () => reject(new DOMException("Timed out", "TimeoutError"));
      if (options.signal.aborted) timeout();
      else options.signal.addEventListener("abort", timeout, { once: true });
    });
    const verifier = remoteVerifier(timeoutFetch, { timeoutDurationMs: 1 });

    await expect(verifier.verify(await tokens.issueToken())).rejects.toMatchObject({
      name: "IdentityProviderUnavailableError",
      kind: "jwks_timeout",
    });
  });

  it("classifies multiple matching signing keys as an identity-provider configuration failure", async () => {
    const tokens = await createTestTokenTools();
    const verifier = remoteVerifier(async () => jwksResponse({
      keys: [tokens.publicJwk, tokens.publicJwk],
    }));

    await expect(verifier.verify(await tokens.issueToken())).rejects.toMatchObject({
      name: "IdentityProviderUnavailableError",
      kind: "jwks_fetch_failed",
    });
  });

  it("classifies network failure and malformed JWKS responses as infrastructure failures", async () => {
    const tokens = await createTestTokenTools();
    const networkVerifier = remoteVerifier(async () => {
      throw new TypeError("network failure with private transport detail");
    });
    const malformedVerifier = remoteVerifier(async () => new Response("{", { status: 200 }));
    const token = await tokens.issueToken();

    await expect(networkVerifier.verify(token)).rejects.toMatchObject({
      name: "IdentityProviderUnavailableError",
      kind: "jwks_fetch_failed",
    });
    await expect(malformedVerifier.verify(token)).rejects.toBeInstanceOf(IdentityProviderUnavailableError);
  });

  it("recovers after a failed JWKS request when the endpoint becomes available", async () => {
    const tokens = await createTestTokenTools();
    let available = false;
    let fetchCount = 0;
    const verifier = remoteVerifier(async () => {
      fetchCount += 1;
      if (!available) throw new TypeError("temporary network outage");
      return jwksResponse({ keys: [tokens.publicJwk] });
    });
    const token = await tokens.issueToken();

    await expect(verifier.verify(token)).rejects.toBeInstanceOf(IdentityProviderUnavailableError);
    available = true;
    await expect(verifier.verify(token)).resolves.toMatchObject({ subjectId: "subject-a" });
    expect(fetchCount).toBe(2);
  });
});
