CREATE TABLE organization_memberships (
  organization_id uuid NOT NULL REFERENCES organizations (id),
  subject_id text NOT NULL CHECK (length(subject_id) BETWEEN 1 AND 255),
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  status text NOT NULL CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (organization_id, subject_id),
  CONSTRAINT organization_memberships_revocation_consistent
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);

ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships FORCE ROW LEVEL SECURITY;

CREATE POLICY organization_memberships_authorization_lookup ON organization_memberships
  FOR SELECT TO installpass_auth
  USING (
    organization_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    AND subject_id = current_setting('app.subject_id', true)
  );

GRANT USAGE ON SCHEMA public TO installpass_auth;
GRANT SELECT ON organization_memberships TO installpass_auth;
