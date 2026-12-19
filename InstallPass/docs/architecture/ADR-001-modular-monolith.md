# ADR-001: Modular monolith

**Status:** Proposto

## Contexto

The README describes the API as a modular monolith, while the product needs a passport core and connected operational workflows. Early service boundaries and operational overhead would make a distributed architecture costly before the domain and workflows are proven.

## Decisão

Structure the backend as a modular monolith. Keep domain modules explicit and communicate through stable internal interfaces. Deploy the API as one unit initially.

## Consequências

The system has one deployment and simpler local development, transactions, and debugging. Module boundaries require discipline so internal dependencies do not become tangled. Independent scaling and deployment can be considered later if evidence justifies them.
