-- Additive migration. No users, credentials or historical records are changed.
CREATE TABLE auth_password_reset_codes (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id INT UNSIGNED NOT NULL UNIQUE,
 issued_by INT UNSIGNED NOT NULL,
 code_mac BINARY(32) NOT NULL,
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 CHECK(attempts <= 5),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 expires_at DATETIME(6) NOT NULL,
 consumed_at DATETIME(6) NULL,
 revoked_at DATETIME(6) NULL,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
 FOREIGN KEY(issued_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(expires_at > created_at)
) ENGINE=InnoDB;

CREATE TABLE auth_recovery_events (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 actor_id INT UNSIGNED NULL,
 user_id INT UNSIGNED NULL,
 event VARCHAR(24) NOT NULL CHECK(event IN ('ISSUED','REPLACED','REJECTED','EXHAUSTED','COMPLETED','RATE_LIMITED','ISSUE_DENIED')),
 identity_mac BINARY(32) NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE RESTRICT,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
 INDEX recovery_user_events(user_id,id)
) ENGINE=InnoDB;

GRANT SELECT,INSERT,UPDATE ON vivero.auth_password_reset_codes TO 'catalog_api'@'%';
GRANT SELECT,INSERT ON vivero.auth_recovery_events TO 'catalog_api'@'%';

-- Revoke even codes issued by an administrator whose authority changes.
CREATE TRIGGER users_revoke_reset_codes AFTER UPDATE ON users FOR EACH ROW
UPDATE auth_password_reset_codes SET revoked_at=UTC_TIMESTAMP(6)
 WHERE (user_id=NEW.id OR issued_by=NEW.id) AND consumed_at IS NULL AND revoked_at IS NULL
 AND (NOT (BINARY OLD.password_hash <=> BINARY NEW.password_hash)
      OR OLD.is_active <> NEW.is_active OR NOT (OLD.role_id <=> NEW.role_id));

INSERT INTO schema_migrations(version) VALUES('041_password_recovery');
