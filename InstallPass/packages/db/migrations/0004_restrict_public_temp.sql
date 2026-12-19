-- The authorization login must not inherit temporary-table access from PUBLIC.
-- InstallPass databases are dedicated; this intentionally removes TEMP from all logins.
DO $migration$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$migration$;
