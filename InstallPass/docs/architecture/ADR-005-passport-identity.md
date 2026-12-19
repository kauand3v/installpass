# ADR-005: Stable passport identity

**Status:** Proposto

## Contexto

Systems and assets need identifiers that remain useful across passport versions and operational changes. Identifiers must not encode names, addresses, customer numbers, or other personally identifiable information (PII).

## Decisão

Assign opaque, immutable identifiers using the `IP-SYS-` prefix for Systems and `IP-AST-` for Assets. Keep identity independent of mutable attributes and PII. Passport versions describe successive snapshots without changing the subject identifier.

## Consequências

References remain stable as details change, and identifiers do not disclose PII. The system must enforce uniqueness and immutability and provide lookup and access controls separately from identifier construction.
