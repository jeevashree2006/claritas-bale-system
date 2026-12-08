-- =====================================================================
-- 20261208_1900_jeeva_auth_sessions.sql  (owner: Jeeva – test defects D-01 / D-02)
-- users.token_version: every issued JWT carries the version it was signed with.
-- Sign-out (and, later, deactivation / password change) bumps the version, so
-- older tokens stop working at once. schema.sql is not edited.
-- =====================================================================

ALTER TABLE users
  ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER is_active;
