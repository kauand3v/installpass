# Passport domain model

## Core concepts

- **Subject (System | Asset):** the entity whose infrastructure identity is documented. A System is a composed or installed system; an Asset is an individual item of equipment. Their opaque IDs use `IP-SYS-` and `IP-AST-` respectively.
- **Passport:** the authoritative, tenant-scoped record for a Subject, containing its identity, assertions, evidence references, and history.
- **PassportVersion:** an immutable, ordered snapshot of a Passport's recorded state at a point in time.
- **Relationship:** a directed, typed, time-bounded connection between Subjects, with validity constrained by `valid_to IS NULL OR valid_to > valid_from`.
- **Evidence:** a traceable source artifact or record supporting what the passport states; binary content may be stored in S3-compatible storage.
- **LifecycleEvent:** an immutable record of a meaningful event in a Subject's lifecycle. It is append-only; no update or delete is allowed.
- **StateAssertion:** a claim about a Subject's state, with provenance, author/source, and recorded time.
- **AccessGrant:** an explicit, scoped authorization to access a Passport or related resources, constrained by tenant policy and application authorization.

## Passport states

The four state perspectives are `as_designed`, `as_installed`, `as_observed`, and `as_reconciled`. These describe the perspective of the passport information; they do not imply that every subject must advance linearly through all four.

## Provenance

Every `StateAssertion` must reference at least one `Evidence` or at least one `Observation`. An assertion without either source is invalid. Preserve source and time information so a later reviewer can understand how a value was established.
