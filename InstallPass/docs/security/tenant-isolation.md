# Tenant Isolation and Security

Tenant isolation is a release blocker, not a later enhancement. Every tenant-owned query and background job must use an authorized organization context. Implement authentication, permission checks, PostgreSQL role strategy, RLS where appropriate, and adversarial cross-tenant tests before using real customer data.