ALTER TABLE customer_accounts
    ADD COLUMN IF NOT EXISTS card_token CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE;

GRANT UPDATE (card_token) ON vivero.customer_accounts TO 'catalog_api'@'%';
GRANT UPDATE (customer_id) ON vivero.sales TO 'catalog_api'@'%';
INSERT INTO schema_migrations (version) VALUES ('045_customer_card');
