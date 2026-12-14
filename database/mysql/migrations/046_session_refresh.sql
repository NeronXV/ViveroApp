-- POST /api/v1/auth/refresh extends an active session. The API may move only
-- expires_at; the absolute cap is enforced by the backend from created_at.
GRANT UPDATE (expires_at) ON vivero.auth_sessions TO 'catalog_api'@'%';
INSERT INTO schema_migrations (version) VALUES ('046_session_refresh');
