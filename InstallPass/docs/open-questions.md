# Open questions

These items require product or engineering clarification before changing the existing scaffold or claiming the initial architecture is fully reconciled.

1. **Roadmap phase numbering:** the README roadmap has five numbered entries, with integrations and automation at 4 and spatial visualization at 5. The governance requirement defers AI, 3D, microservices, and manufacturer connectors until Phase 4. Confirm whether this refers to the README's numbered item 4 or a separate roadmap phase definition.
2. **Node version:** the README says Node.js LTS but does not pin a release. `.nvmrc` uses the `lts/*` alias until a specific supported LTS version is selected.
3. **License:** the requested placeholder says “UNLICENSED — ver README”; confirm the intended licensing terms before replacing it with a real license.
4. **Production identity provider and claims:** no provider is selected. Confirm a provider's documented RFC 9068 access-token behavior, issuer, API audience, JWKS URL, allowed client IDs, and the custom organization-claim name before setting authentication environment variables. Current `org_id` fixtures are test-only.
5. **Authorization matrix:** approve or revise the proposed role/action matrix in ADR-006 before adding write or administrative business routes. In particular, confirm whether `member` may create or update operational data.
