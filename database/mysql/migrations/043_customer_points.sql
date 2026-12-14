CREATE TABLE IF NOT EXISTS customer_point_movements (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id INT UNSIGNED NOT NULL,
    sale_id INT UNSIGNED NOT NULL,
    movement_type VARCHAR(8) NOT NULL,
    points_delta BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY customer_point_sale_movement (sale_id, movement_type),
    KEY customer_point_history (customer_id, id),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
    FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE RESTRICT,
    CHECK ((movement_type = 'EARN' AND points_delta > 0)
        OR (movement_type = 'REFUND' AND points_delta < 0))
) ENGINE=InnoDB;

-- Cashier writes the payment before transitioning the sale, in one transaction.
-- Historical sales and pending orders do not earn points.
CREATE TRIGGER IF NOT EXISTS customer_points_on_sale_paid AFTER UPDATE ON sales FOR EACH ROW
BEGIN
    IF OLD.status = 'SENT_TO_CASHIER' AND NEW.status = 'PAID' AND NEW.customer_id IS NOT NULL THEN
        INSERT INTO customer_point_movements (customer_id, sale_id, movement_type, points_delta)
        SELECT NEW.customer_id, NEW.id, 'EARN', amount_due_cents DIV 1000
        FROM cashier_payments
        WHERE sale_id = NEW.id AND amount_due_cents >= 1000;
    END IF;
END;

-- Current refunds return the full payment. Reverse the original credit so a
-- future rate change cannot affect the amount reversed.
CREATE TRIGGER IF NOT EXISTS customer_points_on_sale_refund AFTER INSERT ON sale_refunds FOR EACH ROW
BEGIN
    INSERT INTO customer_point_movements (customer_id, sale_id, movement_type, points_delta)
    SELECT customer_id, sale_id, 'REFUND', -points_delta
    FROM customer_point_movements
    WHERE sale_id = NEW.sale_id AND movement_type = 'EARN';
END;

INSERT INTO schema_migrations (version) VALUES ('043_customer_points');
