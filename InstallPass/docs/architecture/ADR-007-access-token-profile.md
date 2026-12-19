# ADR-007: Explicit JWT access-token profile

**Status:** Proposto

## Contexto

OIDC deployments can issue different token types and provider-specific claims. Accepting a signed generic JWT without proving its API access-token purpose risks ID-token/cross-JWT confusion. No identity provider or token claim mapping has been selected for InstallPass.

## Decisão

The API verifier supports only the explicitly configured RFC 9068 JWT access-token profile. It requires RS256, `typ` equal to `at+jwt` or `application/at+jwt`, the RFC 9068 issuer, subject, audience, expiry, issued-at, client ID, and JWT ID claims, plus a separately configured provider organization-claim mapping. Allowed client IDs are configured explicitly. Missing or unsupported profile configuration fails closed; there is no generic JWT or permissive development profile.

## Consequências

This implementation defines a testable contract without selecting an identity provider. Production protected routes remain unavailable until the owner selects a provider and confirms its documented token format, issuer, audience, JWKS URL, client IDs, and organization claim. A different provider-specific profile requires a separately documented contract and review rather than a silent fallback.
