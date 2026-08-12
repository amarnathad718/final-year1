CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(50) UNIQUE NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  category VARCHAR(100) NOT NULL,
  unit_volume NUMERIC(10,4) NOT NULL DEFAULT 0.01,
  unit_weight NUMERIC(10,4) NOT NULL DEFAULT 0.1
);

CREATE TABLE IF NOT EXISTS demand_forecasts (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(50) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  warehouse_id INTEGER NOT NULL,
  horizon_days INTEGER NOT NULL,
  predicted_demand INTEGER NOT NULL,
  confidence_low INTEGER NOT NULL,
  confidence_high INTEGER NOT NULL,
  generated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_status (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(50) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  current_stock INTEGER NOT NULL,
  reorder_point INTEGER NOT NULL,
  safety_stock INTEGER NOT NULL,
  lead_time_days INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS warehouse_bins (
  id SERIAL PRIMARY KEY,
  zone VARCHAR(10) NOT NULL,
  rack VARCHAR(20) NOT NULL,
  bin VARCHAR(30) UNIQUE NOT NULL,
  capacity_units INTEGER NOT NULL,
  occupied_units INTEGER NOT NULL,
  sku VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS utilization_metrics (
  id SERIAL PRIMARY KEY,
  date DATE NOT NULL,
  utilized_capacity_pct NUMERIC(5,2) NOT NULL,
  dead_space_pct NUMERIC(5,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS sales_trends (
  id SERIAL PRIMARY KEY,
  month VARCHAR(7) NOT NULL,
  total_orders INTEGER NOT NULL,
  gross_sales NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_sales_transactions (
  id BIGSERIAL PRIMARY KEY,
  invoice_no VARCHAR(30) NOT NULL,
  invoice_date TIMESTAMP NOT NULL,
  sku VARCHAR(50) NOT NULL,
  product_name VARCHAR(255) NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  revenue NUMERIC(12,2) NOT NULL,
  country VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,
    po_number VARCHAR(50) UNIQUE NOT NULL,
    sku VARCHAR(50) NOT NULL,
    supplier_name VARCHAR(150) NOT NULL,
    ordered_quantity INTEGER NOT NULL DEFAULT 0,
    received_quantity INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    status_reason VARCHAR(255) DEFAULT '',
    approved_at TIMESTAMP NULL,
    sent_at TIMESTAMP NULL,
    expected_delivery_date DATE NULL,
    cancelled_at TIMESTAMP NULL,
    completed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS goods_receipts (
    id SERIAL PRIMARY KEY,
    po_number VARCHAR(50) NOT NULL,
    sku VARCHAR(50) NOT NULL,
    quantity_received INTEGER NOT NULL DEFAULT 0,
    received_at TIMESTAMP NOT NULL DEFAULT NOW(),
    notes VARCHAR(255) DEFAULT '',
    FOREIGN KEY (po_number) REFERENCES purchase_orders(po_number) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_raw_sales_invoice_date ON raw_sales_transactions(invoice_date);
CREATE INDEX IF NOT EXISTS idx_raw_sales_sku ON raw_sales_transactions(sku);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_sku ON purchase_orders(sku);
  ('SKU-1002', 'Mechanical Keyboard', 1, 30, 280, 240, 320),
  ('SKU-1003', 'USB-C Hub', 1, 30, 330, 290, 370),
  ('SKU-1004', 'Laptop Stand', 1, 30, 210, 180, 240);

INSERT INTO inventory_status (sku, product_name, current_stock, reorder_point, safety_stock, lead_time_days)
VALUES
  ('SKU-1001', 'Wireless Mouse', 135, 120, 40, 5),
  ('SKU-1002', 'Mechanical Keyboard', 74, 90, 30, 7),
  ('SKU-1003', 'USB-C Hub', 122, 95, 28, 6),
  ('SKU-1004', 'Laptop Stand', 58, 70, 24, 8);

INSERT INTO warehouse_bins (zone, rack, bin, capacity_units, occupied_units, sku)
VALUES
  ('A', 'A1', 'A1-01', 100, 88, 'SKU-1001'),
  ('A', 'A1', 'A1-02', 100, 52, 'SKU-1002'),
  ('B', 'B3', 'B3-01', 120, 60, 'SKU-1003'),
  ('C', 'C2', 'C2-04', 140, 41, 'SKU-1004')
ON CONFLICT (bin) DO NOTHING;

INSERT INTO utilization_metrics (date, utilized_capacity_pct, dead_space_pct)
VALUES
  ('2026-01-01', 71.00, 9.00),
  ('2026-02-01', 76.00, 8.00),
  ('2026-03-01', 82.00, 6.00);

INSERT INTO sales_trends (month, total_orders, gross_sales)
VALUES
  ('2025-10', 4200, 210000.00),
  ('2025-11', 5100, 260000.00),
  ('2025-12', 6600, 345000.00),
  ('2026-01', 4700, 238000.00),
  ('2026-02', 4950, 249500.00),
  ('2026-03', 5300, 273000.00);
