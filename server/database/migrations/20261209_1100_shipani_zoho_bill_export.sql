-- Owner: Shipani. Accept the real Zoho Books "Bills" export (one row per bill line item).
-- - Zoho bill numbers can be long; one Claritas bill per line gets "<Zoho bill no>/<line>"
-- - Zoho warehouse names are mapped to Claritas warehouses
-- - Lines that are not bale-based purchases (services, internal transfers, already paid in Zoho) are SKIPPED, not errors

ALTER TABLE purchase_bills
  MODIFY bill_no VARCHAR(64) NOT NULL,
  ADD COLUMN zoho_bill_number VARCHAR(64) NULL AFTER zoho_bill_id,
  ADD COLUMN zoho_status VARCHAR(20) NULL AFTER zoho_bill_number;

ALTER TABLE warehouses
  ADD COLUMN zoho_name VARCHAR(100) NULL AFTER name,
  ADD UNIQUE KEY uq_warehouse_zoho_name (zoho_name);

ALTER TABLE uploaded_report_rows
  MODIFY status ENUM('VALID','INVALID','DUPLICATE','IMPORTED','SKIPPED') NOT NULL;

ALTER TABLE uploaded_reports
  ADD COLUMN skipped_rows INT UNSIGNED NOT NULL DEFAULT 0 AFTER duplicate_rows,
  ADD COLUMN source_format VARCHAR(20) NULL AFTER source;
