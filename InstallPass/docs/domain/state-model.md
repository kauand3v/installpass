# Passport state model

## Allowed transitions

The states represent distinct views of a subject, so a subject may gain new evidence in different orders. A transition is recorded as a new assertion/version; previous assertions are retained.

```text
as_designed  ──installation evidence──> as_installed
as_designed  ──field observation──────> as_observed
as_installed ──new observation────────> as_observed
as_observed  ──reconciliation────────> as_reconciled
as_installed ──reconciliation────────> as_reconciled
```

Additional evidence may create a new assertion in the same state. Reconciliation can be repeated as new observations arrive, creating a new reconciliation record and passport version; prior records remain intact. A correction is recorded as a superseding assertion with provenance, never by rewriting history.

## Reconciliation invariant

`as_reconciled` exists only when a reconciliation has been recorded. That record must identify the inputs compared, the result, and its provenance, including at least one Evidence or Observation. A label change alone cannot create the reconciled state.
