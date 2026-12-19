# ADR-002: PostgreSQL as the relationship graph

**Status:** Proposto

## Contexto

The passport must represent systems, assets, and their time-bounded relationships. A graph database such as Neo4j could express traversals directly, but the initial product also needs transactional lifecycle records, tenant isolation, and durable relational constraints.

## Decisão

Use PostgreSQL 16 as the system of record, representing relationships as temporal relational data and using recursive queries where graph traversal is needed. Do not introduce Neo4j at the start.

## Consequências

The initial platform has one primary data store and can enforce relational, temporal, and tenant constraints together. Traversal queries may need careful indexing and performance review. Reconsider a graph store only when measured workloads demonstrate a concrete need.
