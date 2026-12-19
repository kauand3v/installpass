-- Local development credentials only. Production credentials must be provisioned
-- through the deployment secret manager.
DO $installpass_role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'installpass_app') THEN
    CREATE ROLE installpass_app
      LOGIN PASSWORD 'installpass_app'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$installpass_role$;

DO $installpass_auth_role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'installpass_auth') THEN
    CREATE ROLE installpass_auth
      LOGIN PASSWORD 'installpass_auth'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$installpass_auth_role$;

GRANT CONNECT ON DATABASE installpass TO installpass_app;
GRANT CONNECT ON DATABASE installpass TO installpass_auth;
