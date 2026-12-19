import type { FastifyReply, FastifyRequest } from "fastify";
import { isMembershipRole, type MembershipRole } from "./membership-repository.js";
import { isTrustedTenantAuthorization } from "../tenancy/tenant-context.js";

export const AUTHORIZATION_ACTIONS = ["read", "create", "update", "delete", "admin"] as const;
export type AuthorizationAction = typeof AUTHORIZATION_ACTIONS[number];

const roleActions: Readonly<Record<MembershipRole, ReadonlySet<AuthorizationAction>>> = {
  owner: new Set(AUTHORIZATION_ACTIONS),
  admin: new Set(["read", "create", "update", "delete"]),
  member: new Set(["read"]),
  viewer: new Set(["read"]),
};

export function isActionAllowed(role: unknown, action: unknown): boolean {
  const knownAction = AUTHORIZATION_ACTIONS.find((known) => known === action);
  if (!isMembershipRole(role) || !knownAction) {
    return false;
  }
  return roleActions[role].has(knownAction);
}

/** Fastify pre-handler for future data routes. Authentication middleware must run first. */
export function requireAuthorizationAction(action: AuthorizationAction) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void | FastifyReply> => {
    const principal = request.authenticatedPrincipal;
    const tenantContext = request.tenantContext;
    if (!isTrustedTenantAuthorization(principal, tenantContext)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    if (!isActionAllowed(principal.membershipRole, action)) {
      return reply.code(403).send({ error: "forbidden" });
    }
  };
}
