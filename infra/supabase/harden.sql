-- Supabase only. Run as the owner after grants.sql. Also turn the Data API off in the dashboard.
REVOKE ALL ON SCHEMA "app" FROM anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA "app" FROM anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "app" FROM anon, authenticated, service_role;
