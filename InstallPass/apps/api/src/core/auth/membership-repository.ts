import {
  withMembershipAuthorizationTransaction,
  type Pool,
} from "@installpass/db";
import type { VerifiedIdentity } from "./oidc-token-verifier.js";

export const MEMBERSHIP_ROLES = ["owner", "admin", "member", "viewer"] as const;
export type MembershipRole = typeof MEMBERSHIP_ROLES[number];
export type MembershipStatus = "active" | "revoked";

export interface OrganizationMembership {
  readonly role: MembershipRole;
  readonly status: MembershipStatus;
}

export interface OrganizationMembershipRepository {
  findMembership(identity: VerifiedIdentity): Promise<OrganizationMembership | null>;
}

interface MembershipRow {
  role: string;
  status: string;
}

interface AuthorizationRoleCheckRow {
  role_name: string;
  elevated: boolean;
  can_inherit: boolean;
  can_login: boolean;
  has_role_memberships: boolean;
  owns_public_relation: boolean;
  can_select_membership: boolean;
  has_unexpected_relation_privileges: boolean;
  has_sequence_privileges: boolean;
  can_create_in_database: boolean;
  can_create_temporary_tables: boolean;
  can_create_schema_objects: boolean;
  can_use_other_schemas: boolean;
  can_use_public_schema: boolean;
  can_execute_public_functions: boolean;
}

const ROLE_CHECK_CACHE_TTL_MS = 30_000;

export function isMembershipRole(value: unknown): value is MembershipRole {
  return typeof value === "string" && MEMBERSHIP_ROLES.some((role) => role === value);
}

export async function assertRestrictedAuthorizationRole(pool: Pool): Promise<void> {
  const result = await pool.query<AuthorizationRoleCheckRow>(`
    SELECT current_user AS role_name,
      (role.rolsuper OR role.rolbypassrls OR role.rolcreatedb OR role.rolcreaterole OR role.rolreplication) AS elevated,
      role.rolinherit AS can_inherit,
      role.rolcanlogin AS can_login,
      EXISTS (
        SELECT 1
        FROM pg_roles AS candidate
        WHERE candidate.oid <> role.oid
          AND pg_has_role(current_user, candidate.oid, 'MEMBER')
      ) AS has_role_memberships,
      EXISTS (
        SELECT 1
        FROM pg_class AS relation
        JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND relation.relowner = role.oid
      ) AS owns_public_relation,
      has_table_privilege(current_user, 'public.organization_memberships', 'SELECT') AS can_select_membership,
      EXISTS (
        SELECT 1
        FROM pg_class AS relation
        JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND (
            (
              schema.nspname = 'public'
              AND relation.relname = 'organization_memberships'
              AND (
                has_table_privilege(current_user, relation.oid, 'INSERT')
                OR has_table_privilege(current_user, relation.oid, 'UPDATE')
                OR has_table_privilege(current_user, relation.oid, 'DELETE')
                OR has_table_privilege(current_user, relation.oid, 'TRUNCATE')
                OR has_table_privilege(current_user, relation.oid, 'REFERENCES')
                OR has_table_privilege(current_user, relation.oid, 'TRIGGER')
                OR has_any_column_privilege(current_user, relation.oid, 'INSERT')
                OR has_any_column_privilege(current_user, relation.oid, 'UPDATE')
                OR has_any_column_privilege(current_user, relation.oid, 'REFERENCES')
              )
            )
            OR (
              (
                schema.nspname <> 'public'
                OR relation.relname <> 'organization_memberships'
              )
              AND (
                has_table_privilege(current_user, relation.oid, 'SELECT')
                OR has_table_privilege(current_user, relation.oid, 'INSERT')
                OR has_table_privilege(current_user, relation.oid, 'UPDATE')
                OR has_table_privilege(current_user, relation.oid, 'DELETE')
                OR has_table_privilege(current_user, relation.oid, 'TRUNCATE')
                OR has_table_privilege(current_user, relation.oid, 'REFERENCES')
                OR has_table_privilege(current_user, relation.oid, 'TRIGGER')
                OR has_any_column_privilege(current_user, relation.oid, 'SELECT')
                OR has_any_column_privilege(current_user, relation.oid, 'INSERT')
                OR has_any_column_privilege(current_user, relation.oid, 'UPDATE')
                OR has_any_column_privilege(current_user, relation.oid, 'REFERENCES')
              )
            )
          )
      ) AS has_unexpected_relation_privileges,
      EXISTS (
        SELECT 1
        FROM pg_class AS sequence
        JOIN pg_namespace AS schema ON schema.oid = sequence.relnamespace
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND sequence.relkind = 'S'
          AND (
            has_sequence_privilege(current_user, sequence.oid, 'USAGE')
            OR has_sequence_privilege(current_user, sequence.oid, 'SELECT')
            OR has_sequence_privilege(current_user, sequence.oid, 'UPDATE')
          )
      ) AS has_sequence_privileges,
      has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_in_database,
      has_database_privilege(current_user, current_database(), 'TEMP') AS can_create_temporary_tables,
      EXISTS (
        SELECT 1
        FROM pg_namespace AS schema
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND has_schema_privilege(current_user, schema.oid, 'CREATE')
      ) AS can_create_schema_objects,
      EXISTS (
        SELECT 1
        FROM pg_namespace AS schema
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND schema.nspname <> 'public'
          AND has_schema_privilege(current_user, schema.oid, 'USAGE')
      ) AS can_use_other_schemas,
      has_schema_privilege(current_user, 'public', 'USAGE') AS can_use_public_schema,
      EXISTS (
        SELECT 1
        FROM pg_proc AS procedure
        JOIN pg_namespace AS schema ON schema.oid = procedure.pronamespace
        WHERE schema.nspname !~ '^pg_'
          AND schema.nspname <> 'information_schema'
          AND has_function_privilege(current_user, procedure.oid, 'EXECUTE')
      ) AS can_execute_public_functions
    FROM pg_roles AS role
    WHERE role.rolname = current_user
  `);
  const row = result.rows[0];
  if (
    !row ||
    row.role_name !== "installpass_auth" ||
    row.elevated ||
    row.can_inherit ||
    !row.can_login ||
    row.has_role_memberships ||
    row.owns_public_relation ||
    !row.can_select_membership ||
    row.has_unexpected_relation_privileges ||
    row.has_sequence_privileges ||
    row.can_create_in_database ||
    row.can_create_temporary_tables ||
    row.can_create_schema_objects ||
    row.can_use_other_schemas ||
    !row.can_use_public_schema ||
    row.can_execute_public_functions
  ) {
    throw new Error("Authorization database role is not restricted to membership SELECT access");
  }
}

export function createOrganizationMembershipRepository(pool: Pool): OrganizationMembershipRepository {
  let roleCheck: Promise<void> | undefined;
  let roleCheckValidUntil = 0;

  async function verifyRole(): Promise<void> {
    if (roleCheck && (roleCheckValidUntil === 0 || Date.now() < roleCheckValidUntil)) {
      return roleCheck;
    }

    const pendingCheck = assertRestrictedAuthorizationRole(pool);
    roleCheck = pendingCheck;
    roleCheckValidUntil = 0;
    try {
      await pendingCheck;
      if (roleCheck === pendingCheck) roleCheckValidUntil = Date.now() + ROLE_CHECK_CACHE_TTL_MS;
    } catch (error) {
      if (roleCheck === pendingCheck) {
        roleCheck = undefined;
        roleCheckValidUntil = 0;
      }
      throw error;
    }
  }

  return {
    async findMembership(identity): Promise<OrganizationMembership | null> {
      await verifyRole();

      return withMembershipAuthorizationTransaction(
        pool,
        { organizationId: identity.organizationId, subjectId: identity.subjectId },
        async (client) => {
          const result = await client.query<MembershipRow>(
            `SELECT role, status
             FROM organization_memberships
             WHERE organization_id = $1 AND subject_id = $2`,
            [identity.organizationId, identity.subjectId],
          );
          const row = result.rows[0];
          if (!row || !isMembershipRole(row.role) || (row.status !== "active" && row.status !== "revoked")) {
            return null;
          }
          return Object.freeze({ role: row.role, status: row.status });
        },
      );
    },
  };
}
