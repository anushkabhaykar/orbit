-- ORBIT Least-Privilege PostgreSQL Setup (idempotent)
-- Run as the postgres superuser:
--   psql -v ON_ERROR_STOP=1 -U postgres -d postgres -h 127.0.0.1 -p 5432 -v orbit_app_password="YOUR_STRONG_PASSWORD" -f server/scripts/setup-db.sql

SELECT format('CREATE ROLE orbit_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'orbit_app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbit_app')\gexec

SELECT format('ALTER ROLE orbit_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'orbit_app_password')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbit_app')\gexec

SELECT format('CREATE DATABASE orbit OWNER orbit_app')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'orbit')\gexec

REVOKE ALL ON DATABASE orbit FROM PUBLIC;
GRANT CONNECT ON DATABASE orbit TO orbit_app;

\connect orbit

-- Allow orbit_app to manage tables inside the public schema of its own database only
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO orbit_app;
ALTER DEFAULT PRIVILEGES FOR ROLE orbit_app IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO orbit_app;
ALTER DEFAULT PRIVILEGES FOR ROLE orbit_app IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO orbit_app;
