-- Keep deployed authorization logins read-only even when an earlier grant was broader.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM installpass_auth;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM installpass_auth;
REVOKE ALL PRIVILEGES ON FUNCTION public.reject_lifecycle_event_mutation() FROM PUBLIC, installpass_auth;

GRANT USAGE ON SCHEMA public TO installpass_auth;
GRANT SELECT ON public.organization_memberships TO installpass_auth;
