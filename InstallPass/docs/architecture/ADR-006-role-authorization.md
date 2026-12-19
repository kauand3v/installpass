# ADR-006: Membership role to action authorization

**Status:** Proposto

## Contexto

An active organization membership proves that a verified subject belongs to the signed candidate organization. It does not by itself authorize every operation. The existing membership schema defines `owner`, `admin`, `member`, and `viewer`, but did not define their allowed actions. Business-data routes are not yet registered.

## Decisão

Use a small action guard with default-deny behavior. The proposed matrix grants `read` to all four roles; `create`, `update`, and `delete` to `owner` and `admin`; and `admin` actions only to `owner`. Unknown roles, unknown actions, and requests without a trusted middleware-created principal and tenant context are denied. Product-owner approval is required before write routes rely on this matrix.

## Consequências

Future handlers can add `requireAuthorizationAction` without introducing a generic policy engine. Membership status is still checked before the guard, and RLS remains a tenant data boundary rather than a role authorization system. The product owner must confirm whether members may create or update operational records before those routes are introduced.
