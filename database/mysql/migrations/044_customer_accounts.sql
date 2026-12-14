-- Self-service creation has no staff actor. Existing staff IDs are preserved.
ALTER TABLE customers MODIFY created_by INT UNSIGNED NULL,
    MODIFY updated_by INT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS customer_accounts (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    customer_id INT UNSIGNED NULL UNIQUE,
    linked_by INT UNSIGNED NULL,
    verified_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
    FOREIGN KEY (linked_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customer_email_challenges (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    token_hash BINARY(32) NOT NULL UNIQUE,
    expires_at DATETIME(6) NOT NULL,
    consumed_at DATETIME(6) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customer_account_sessions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    account_id INT UNSIGNED NOT NULL,
    token_hash BINARY(32) NOT NULL UNIQUE,
    expires_at DATETIME(6) NOT NULL,
    revoked_at DATETIME(6) NULL,
    FOREIGN KEY (account_id) REFERENCES customer_accounts(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

GRANT SELECT, INSERT ON vivero.customer_accounts TO 'catalog_api'@'%';
GRANT UPDATE (customer_id, linked_by) ON vivero.customer_accounts TO 'catalog_api'@'%';
GRANT SELECT, INSERT ON vivero.customer_email_challenges TO 'catalog_api'@'%';
GRANT UPDATE (email, token_hash, expires_at, consumed_at) ON vivero.customer_email_challenges TO 'catalog_api'@'%';
GRANT SELECT, INSERT ON vivero.customer_account_sessions TO 'catalog_api'@'%';
GRANT UPDATE (revoked_at) ON vivero.customer_account_sessions TO 'catalog_api'@'%';
GRANT SELECT ON vivero.customer_point_movements TO 'catalog_api'@'%';
INSERT INTO schema_migrations (version) VALUES ('044_customer_accounts');
