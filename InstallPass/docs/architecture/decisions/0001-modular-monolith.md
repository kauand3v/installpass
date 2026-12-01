# ADR 0001: Start with a Modular Monolith

- Status: Accepted for initial scaffold
- Decision: Organize business capabilities as modules inside one API application.
- Context: The product is early and does not yet justify distributed services.
- Consequences: Simpler local development and deployment; module boundaries must be enforced in code and tests.