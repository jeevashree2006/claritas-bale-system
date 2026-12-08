-- =====================================================================
-- Material In module (owner: Shipani)
-- Adds the fields and history tables needed by Users, Business Rules, Vendors,
-- Bills, Warehouses, Machines, Assemblies, Machine Downtime and Uploaded Reports.
-- Only touches tables owned by the Material In module (see docs/DATABASE_SCHEMA.md).
-- =====================================================================

-- ---------- Users ----------
ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL AFTER email;

-- ---------- Vendors ----------
ALTER TABLE vendors
  ADD COLUMN contact_person VARCHAR(120) NULL AFTER name,
  ADD COLUMN gst_number VARCHAR(15) NULL AFTER address,
  ADD KEY idx_vendors_name (name);

-- ---------- Warehouses ----------
ALTER TABLE warehouses ADD COLUMN address VARCHAR(255) NULL AFTER city;

-- ---------- Machines ----------
ALTER TABLE machines
  ADD COLUMN code VARCHAR(20) NULL AFTER warehouse_id,
  ADD COLUMN machine_type VARCHAR(60) NULL AFTER name,
  ADD COLUMN capacity_kg_per_hr DECIMAL(10,2) NULL AFTER machine_type,
  ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD UNIQUE KEY uq_machine_code (code);
UPDATE machines SET code = CONCAT('M-', LPAD(id, 3, '0')) WHERE code IS NULL;

-- ---------- Conversions (Assemblies) ----------
ALTER TABLE conversions
  ADD COLUMN machine_id SMALLINT UNSIGNED NULL AFTER warehouse_id,
  ADD COLUMN operator_name VARCHAR(120) NULL AFTER baled_qty,
  ADD COLUMN verified_by INT UNSIGNED NULL AFTER recorded_by,
  ADD COLUMN verified_at DATETIME NULL AFTER verified_by,
  ADD CONSTRAINT fk_conv_machine  FOREIGN KEY (machine_id)  REFERENCES machines(id),
  ADD CONSTRAINT fk_conv_verifier FOREIGN KEY (verified_by) REFERENCES users(id);
UPDATE conversions SET status = 'RECORDED' WHERE status = 'REJECTED';
ALTER TABLE conversions MODIFY COLUMN status
  ENUM('RECORDED','PENDING_VERIFICATION','VERIFIED','FLAGGED') NOT NULL DEFAULT 'PENDING_VERIFICATION';
UPDATE conversions SET status = 'PENDING_VERIFICATION' WHERE status = 'RECORDED';
ALTER TABLE conversions MODIFY COLUMN status
  ENUM('PENDING_VERIFICATION','VERIFIED','FLAGGED') NOT NULL DEFAULT 'PENDING_VERIFICATION';

CREATE TABLE IF NOT EXISTS conversion_verifications (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversion_id  INT UNSIGNED NOT NULL,
  action         ENUM('SUBMITTED','UPDATED','VERIFIED','FLAGGED','RESUBMITTED') NOT NULL,
  note           VARCHAR(255) NULL,
  acted_by       INT UNSIGNED NOT NULL,
  acted_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cv_conv (conversion_id, acted_at),
  CONSTRAINT fk_cv_conv FOREIGN KEY (conversion_id) REFERENCES conversions(id),
  CONSTRAINT fk_cv_user FOREIGN KEY (acted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Machine downtime ----------
ALTER TABLE machine_downtimes
  ADD COLUMN description TEXT NULL AFTER reason,
  ADD COLUMN resolved_by INT UNSIGNED NULL AFTER declared_by,
  ADD COLUMN resolved_at DATETIME NULL AFTER resolved_by,
  ADD COLUMN resolution_note VARCHAR(255) NULL AFTER resolved_at,
  ADD CONSTRAINT fk_dt_resolver FOREIGN KEY (resolved_by) REFERENCES users(id);

-- ---------- Uploaded reports ----------
ALTER TABLE uploaded_reports
  ADD COLUMN stored_path VARCHAR(255) NULL AFTER file_hash,
  ADD COLUMN file_size INT UNSIGNED NULL AFTER stored_path,
  ADD COLUMN valid_rows INT UNSIGNED NOT NULL DEFAULT 0 AFTER total_rows,
  ADD COLUMN duplicate_rows INT UNSIGNED NOT NULL DEFAULT 0 AFTER rejected_rows,
  ADD COLUMN processed_at DATETIME NULL AFTER uploaded_at;
ALTER TABLE uploaded_reports MODIFY COLUMN status
  ENUM('RECEIVED','LOADED','PARTIALLY_LOADED','REJECTED','DUPLICATE',
       'UPLOADED','VALIDATING','VALIDATION_FAILED','VALIDATED','PARTIALLY_PROCESSED','PROCESSED') NOT NULL DEFAULT 'UPLOADED';
UPDATE uploaded_reports SET status = CASE status
  WHEN 'RECEIVED' THEN 'UPLOADED' WHEN 'LOADED' THEN 'PROCESSED' WHEN 'PARTIALLY_LOADED' THEN 'PARTIALLY_PROCESSED'
  WHEN 'REJECTED' THEN 'VALIDATION_FAILED' WHEN 'DUPLICATE' THEN 'VALIDATION_FAILED' ELSE status END;
ALTER TABLE uploaded_reports MODIFY COLUMN status
  ENUM('UPLOADED','VALIDATING','VALIDATION_FAILED','VALIDATED','PARTIALLY_PROCESSED','PROCESSED') NOT NULL DEFAULT 'UPLOADED';

CREATE TABLE IF NOT EXISTS uploaded_report_rows (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  report_id   INT UNSIGNED NOT NULL,
  row_no      INT UNSIGNED NOT NULL,                     -- 1 = first data row after the header
  status      ENUM('VALID','INVALID','DUPLICATE','IMPORTED') NOT NULL,
  errors      TEXT NULL,                                 -- JSON array of messages
  raw_data    TEXT NOT NULL,                             -- JSON object of the CSV row
  entity_id   INT UNSIGNED NULL,                         -- purchase_bills.id or conversions.id once imported
  UNIQUE KEY uq_report_row (report_id, row_no),
  CONSTRAINT fk_urr_report FOREIGN KEY (report_id) REFERENCES uploaded_reports(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Business rules ----------
ALTER TABLE business_rules
  ADD COLUMN description VARCHAR(255) NULL AFTER label,
  ADD COLUMN confirmed_by INT UNSIGNED NULL AFTER updated_by,
  ADD COLUMN confirmed_at DATETIME NULL AFTER confirmed_by,
  ADD CONSTRAINT fk_rules_confirmer FOREIGN KEY (confirmed_by) REFERENCES users(id);
ALTER TABLE business_rules MODIFY COLUMN status
  ENUM('PROPOSED','NOT_FINALIZED','TO_BE_CONFIGURED','PENDING_CONFIRMATION','CONFIRMED') NOT NULL DEFAULT 'PENDING_CONFIRMATION';
UPDATE business_rules SET status = 'PENDING_CONFIRMATION' WHERE status <> 'CONFIRMED';
ALTER TABLE business_rules MODIFY COLUMN status
  ENUM('PENDING_CONFIRMATION','CONFIRMED') NOT NULL DEFAULT 'PENDING_CONFIRMATION';

CREATE TABLE IF NOT EXISTS business_rule_history (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rule_id     SMALLINT UNSIGNED NOT NULL,
  action      ENUM('UPDATED','CONFIRMED') NOT NULL,
  old_value   VARCHAR(40) NULL,
  new_value   VARCHAR(40) NULL,
  old_status  VARCHAR(30) NULL,
  new_status  VARCHAR(30) NULL,
  note        VARCHAR(255) NULL,
  changed_by  INT UNSIGNED NOT NULL,
  changed_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_brh_rule (rule_id, changed_at),
  CONSTRAINT fk_brh_rule FOREIGN KEY (rule_id) REFERENCES business_rules(id),
  CONSTRAINT fk_brh_user FOREIGN KEY (changed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
