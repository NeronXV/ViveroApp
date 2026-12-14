-- Additive: historical products, drafts and supplier codes are preserved.
CREATE TABLE commercial_presentations (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 label VARCHAR(120) NOT NULL UNIQUE,
 created_by INT UNSIGNED NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(CHAR_LENGTH(TRIM(label)) BETWEEN 1 AND 120)
) ENGINE=InnoDB;
INSERT INTO commercial_presentations(label) VALUES
('Bolsa B1'),
('Bolsa B2'),
('Bolsa B3'),
('Bolsa B4'),
('Bolsa B6'),
('Bolsa B7'),
('Bolsa B8'),
('Bolsa B10'),
('Bolsa B12'),
('Bolsa B20'),
('Bolsa B30'),
('Bolsa B01'),
('Bolsa B02'),
('Bolsa B03'),
('Bolsa B04'),
('Bolsa B06'),
('Bolsa B07'),
('Maceta M2'),
('Maceta M3'),
('Maceta M4'),
('Maceta M6'),
('Maceta M7'),
('Maceta M8'),
('Maceta M10'),
('Maceta M11'),
('Maceta M12'),
('Maceta M03'),
('Maceta M06'),
('G5'),
('CAJA'),
('ROLLO'),
('1M'),
('Colgante');
ALTER TABLE products
 ADD presentation_id INT UNSIGNED NULL,
 ADD maximum_height_cm DECIMAL(10,2) NULL CHECK(maximum_height_cm > 0),
 ADD special_care VARCHAR(2000) NOT NULL DEFAULT '',
 ADD CONSTRAINT product_commercial_presentation_fk FOREIGN KEY(presentation_id) REFERENCES commercial_presentations(id) ON DELETE RESTRICT,
 ADD commercial_identity BINARY(32) GENERATED ALWAYS AS (IF(presentation_id IS NULL,NULL,UNHEX(SHA2(CONCAT(LOWER(TRIM(common_name)),'#',presentation_id),256)))) STORED UNIQUE;
GRANT SELECT,INSERT ON vivero.commercial_presentations TO 'catalog_api'@'%';
GRANT UPDATE(presentation_id,maximum_height_cm,special_care) ON vivero.products TO 'catalog_api'@'%';
INSERT INTO schema_migrations(version) VALUES('042_plant_commercial_details');
