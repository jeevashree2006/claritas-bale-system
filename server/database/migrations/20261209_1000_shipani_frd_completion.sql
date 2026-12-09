-- =====================================================================
-- 20261209_1000_shipani_frd_completion.sql
-- Closes the gaps between the app and the FRD / PRD (Bale-Based Payment, 4 Dec 2026):
--   BR-3 shrinkage tolerance, BR-4 quality deductions, BR-6 small lots,
--   BR-7/8 downtime (waiting clock + manual mode), BR-9 netting after restart,
--   BR-10 conversion monitor, BR-11 approver ≠ releaser (no schema needed),
--   FR-1/2 report intake, FR-19 reason per payment line, FR-22/23 statements and reports,
--   agents (conversion monitor, anomaly, vendor communication, reporting), tamper-evident audit.
-- Only ADDs columns / tables / enum values – no data is removed.
-- =====================================================================

-- ---------- purchase_bills: explainable status + quality report ----------
ALTER TABLE purchase_bills
  ADD COLUMN status_reason          VARCHAR(255) NULL AFTER status,
  ADD COLUMN status_since           DATETIME     NULL AFTER status_reason,
  ADD COLUMN quality_deduction_pct  DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER rate_per_kg,
  ADD COLUMN inferior_flag          TINYINT(1)   NOT NULL DEFAULT 0 AFTER quality_deduction_pct,
  ADD COLUMN quality_report_id      INT UNSIGNED NULL AFTER inferior_flag;
UPDATE purchase_bills SET status_since = COALESCE(updated_at, created_at) WHERE status_since IS NULL;

-- ---------- warehouses: payment mode (BR-8) + people who receive alerts ----------
ALTER TABLE warehouses
  ADD COLUMN payment_mode        ENUM('BALE','MANUAL') NOT NULL DEFAULT 'BALE' AFTER is_active,
  ADD COLUMN manual_since        DATETIME     NULL AFTER payment_mode,
  ADD COLUMN manual_reason       VARCHAR(255) NULL AFTER manual_since,
  ADD COLUMN supervisor_name     VARCHAR(120) NULL AFTER address,
  ADD COLUMN plant_manager_name  VARCHAR(120) NULL AFTER supervisor_name;

-- ---------- payments: new bases, explanation, quantities behind the amount ----------
ALTER TABLE payments
  MODIFY basis ENUM('FIFO','EXCEPTION','SMALL_LOT','PURCHASE_BASED') NOT NULL,
  ADD COLUMN gross_amount         DECIMAL(14,2) NULL AFTER approved_amount,          -- qty × rate before deductions
  ADD COLUMN quality_deduction    DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER gross_amount,
  ADD COLUMN netted_amount        DECIMAL(14,2) NOT NULL DEFAULT 0 AFTER quality_deduction,
  ADD COLUMN tolerance_qty        DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER qty,        -- BR-3 shortfall treated as baled
  ADD COLUMN advance_covered_qty  DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER tolerance_qty, -- kg already paid ahead (no double pay)
  ADD COLUMN exception_id         INT UNSIGNED  NULL AFTER approval_id,
  ADD COLUMN reason               VARCHAR(600)  NULL,
  ADD KEY idx_pay_basis (basis, status),
  ADD CONSTRAINT fk_pay_exception FOREIGN KEY (exception_id) REFERENCES payment_exceptions(id);

-- ---------- exceptions: anomaly types ----------
ALTER TABLE payment_exceptions
  MODIFY type ENUM('MAX_WAIT_EXCEEDED','SMALL_LOT','MISSING_CONVERSION','MACHINE_DOWNTIME','UNUSUAL_YIELD','QUALITY_DEDUCTION',
                   'DUPLICATE_CONVERSION','SUSPICIOUS_TRANSACTION','DUPLICATE_BILL','LATE_CONVERSION','FALLING_YIELD') NOT NULL,
  ADD COLUMN vendor_id INT UNSIGNED NULL AFTER conversion_id,
  ADD CONSTRAINT fk_exc_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id);

-- ---------- alerts: who it is for, what it is about ----------
ALTER TABLE alerts
  ADD COLUMN alert_type   VARCHAR(40)  NULL AFTER level,
  ADD COLUMN target_role  VARCHAR(30)  NULL AFTER alert_type,     -- SUPERVISOR | PLANT_MANAGER | APPROVER | FINANCE | MANAGEMENT
  ADD COLUMN sent_to      VARCHAR(160) NULL AFTER target_role;

-- ---------- reports: quality report type; agent-loaded rows have no user ----------
ALTER TABLE uploaded_reports
  MODIFY report_type ENUM('ZOHO_PURCHASE','CONVERSION','QUALITY','OTHER') NOT NULL;
ALTER TABLE conversion_verifications MODIFY acted_by INT UNSIGNED NULL;

-- ---------- BR-10 conversion monitor: one row per warehouse per day ----------
CREATE TABLE IF NOT EXISTS conversion_checks (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  warehouse_id  SMALLINT UNSIGNED NOT NULL,
  check_date    DATE          NOT NULL,
  status        ENUM('OK','MISSING','LOW','RESOLVED','NOT_WORKING_DAY') NOT NULL,
  baled_qty     DECIMAL(12,2) NOT NULL DEFAULT 0,
  expected_qty  DECIMAL(12,2) NULL,                       -- 7-day average used for the LOW check
  open_bills    INT UNSIGNED  NOT NULL DEFAULT 0,
  alerted_at    DATETIME      NULL,                       -- supervisor alerted
  escalated_at  DATETIME      NULL,                       -- manager alerted
  resolved_at   DATETIME      NULL,                       -- conversion posted afterwards
  note          VARCHAR(255)  NULL,
  checked_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_conv_check (warehouse_id, check_date),
  KEY idx_conv_check_status (status, check_date),
  CONSTRAINT fk_cc_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- BR-7 / BR-10 waiting clock: days that do not count towards the maximum wait ----------
CREATE TABLE IF NOT EXISTS wait_pause_days (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  warehouse_id  SMALLINT UNSIGNED NOT NULL,
  pause_date    DATE         NOT NULL,
  reason        ENUM('CONVERSION_MISSING','DOWNTIME') NOT NULL,
  source_id     INT UNSIGNED NULL,                        -- conversion_checks.id or machine_downtimes.id
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pause (warehouse_id, pause_date, reason),
  CONSTRAINT fk_pause_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- BR-9 netting after restart ----------
CREATE TABLE IF NOT EXISTS vendor_nettings (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  netting_no      VARCHAR(20)   NOT NULL UNIQUE,
  vendor_id       INT UNSIGNED  NOT NULL,
  bill_id         INT UNSIGNED  NOT NULL,                 -- bill that was paid ahead of baling
  warehouse_id    SMALLINT UNSIGNED NOT NULL,
  qty             DECIMAL(12,2) NOT NULL,                 -- kg paid but not baled
  amount          DECIMAL(14,2) NOT NULL,                 -- value to recover from the vendor's next bills
  applied_amount  DECIMAL(14,2) NOT NULL DEFAULT 0,
  status          ENUM('PROPOSED','ACTIVE','APPLIED','DISMISSED') NOT NULL DEFAULT 'PROPOSED',
  reason          TEXT          NOT NULL,
  proposed_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by      INT UNSIGNED  NULL,
  decided_at      DATETIME      NULL,
  decision_note   VARCHAR(500)  NULL,
  KEY idx_net_vendor (vendor_id, status),
  CONSTRAINT fk_net_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  CONSTRAINT fk_net_bill   FOREIGN KEY (bill_id) REFERENCES purchase_bills(id),
  CONSTRAINT fk_net_wh     FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_net_user   FOREIGN KEY (decided_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS netting_applications (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  netting_id  INT UNSIGNED  NOT NULL,
  payment_id  INT UNSIGNED  NOT NULL,
  amount      DECIMAL(14,2) NOT NULL,
  reversed    TINYINT(1)    NOT NULL DEFAULT 0,          -- payment rejected → amount returned to the netting
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_na_net FOREIGN KEY (netting_id) REFERENCES vendor_nettings(id),
  CONSTRAINT fk_na_pay FOREIGN KEY (payment_id) REFERENCES payments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Vendor communication agent: drafts only, a person approves ----------
CREATE TABLE IF NOT EXISTS vendor_messages (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendor_id    INT UNSIGNED  NOT NULL,
  kind         ENUM('PAYMENT','PENDING','STATUS') NOT NULL,
  subject      VARCHAR(200)  NOT NULL,
  body         TEXT          NOT NULL,
  status       ENUM('DRAFT','APPROVED','SENT','DISCARDED') NOT NULL DEFAULT 'DRAFT',
  drafted_by   VARCHAR(40)   NOT NULL DEFAULT 'VENDOR_COMM',
  drafted_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  decided_by   INT UNSIGNED  NULL,
  decided_at   DATETIME      NULL,
  sent_at      DATETIME      NULL,
  KEY idx_vm_vendor (vendor_id, status),
  CONSTRAINT fk_vm_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  CONSTRAINT fk_vm_user   FOREIGN KEY (decided_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Reporting agent: saved daily / weekly / monthly reports ----------
CREATE TABLE IF NOT EXISTS generated_reports (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  report_kind   ENUM('DAILY_PENDING_BALES','WEEKLY_SUMMARY','MONTHLY_VENDOR_YIELD') NOT NULL,
  period_key    VARCHAR(20)  NOT NULL,                    -- 2026-12-09 | 2026-W50 | 2026-12
  payload       LONGTEXT     NOT NULL,                    -- JSON
  generated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gen_report (report_kind, period_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Scheduler bookkeeping: each daily job runs once per day ----------
CREATE TABLE IF NOT EXISTS job_runs (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job         VARCHAR(40)  NOT NULL,
  run_date    DATE         NOT NULL,
  started_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME     NULL,
  status      ENUM('RUNNING','SUCCESS','FAILED') NOT NULL DEFAULT 'RUNNING',
  summary     TEXT         NULL,
  UNIQUE KEY uq_job_day (job, run_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Audit: tamper-evident hash chain (entries cannot be edited unnoticed) ----------
ALTER TABLE audit_logs
  ADD COLUMN prev_hash CHAR(64) NULL,
  ADD COLUMN row_hash  CHAR(64) NULL;

-- ---------- New business rules (no values assumed – an Admin enters and confirms each one) ----------
INSERT INTO business_rules (rule_key, label, description, value, unit, status, note) VALUES
  ('CONVERSION_CUTOFF_HOUR', 'Daily conversion cutoff', 'Hour of the day (0–23) by which each warehouse must post its conversion', NULL, 'hour', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('ESCALATION_HRS', 'Escalation time', 'Hours after the supervisor alert before a missing conversion is escalated to the plant manager', NULL, 'hours', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('LOW_CONVERSION_PCT', 'Low conversion level', 'A day''s baled kg below this % of the 7-day average is flagged as a low conversion', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('WEEKLY_OFF_DAY', 'Weekly off day', 'Day with no conversion check (0 = Sunday … 6 = Saturday)', NULL, 'weekday', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('DAILY_RUN_HOUR', 'Daily run time', 'Hour of the day (0–23) the daily cycle runs; must be before the payment run', NULL, 'hour', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('ANOMALY_YIELD_DROP_PCT', 'Vendor yield drop', 'Flag a vendor whose monthly yield falls by at least this many percentage points', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
  ('LATE_CONVERSION_DAYS', 'Late conversion', 'Flag a large conversion posted this many days or more after its conversion date', NULL, 'days', 'PENDING_CONFIRMATION', 'Awaiting client confirmation')
ON DUPLICATE KEY UPDATE label = VALUES(label);

UPDATE business_rules SET label = 'Downtime threshold',
       description = 'Downtime shorter than this only pauses the waiting clock; at or above it the warehouse moves to manual, purchase-based approval'
 WHERE rule_key = 'DOWNTIME_GRACE_HRS';
UPDATE business_rules SET description = 'A vendor whose total pending (unbaled) quantity is below this is paid without waiting for bales'
 WHERE rule_key = 'SMALL_LOT_KG';
UPDATE business_rules SET description = 'Bills not baled within this many days (waiting clock, pauses excluded) go to the approver'
 WHERE rule_key = 'MAX_WAIT_DAYS';
UPDATE business_rules SET description = 'A bill whose unbaled shortfall is within this % of its accepted quantity counts as fully baled'
 WHERE rule_key = 'SHRINKAGE_TOLERANCE_PCT';

-- ---------- Agents named in the FRD ----------
INSERT INTO agents (code, name, description) VALUES
  ('CONVERSION_MONITOR', 'Conversion Monitor Agent', 'Checks each warehouse for conversions at the cutoff, flags "Conversion pending", alerts the supervisor then the manager'),
  ('ANOMALY', 'Anomaly Agent', 'Flags falling vendor yield, large late conversions and double entries with a plain-language explanation'),
  ('VENDOR_COMM', 'Vendor Communication Agent', 'Drafts payment and pending-bale messages for a person to approve'),
  ('REPORTING', 'Reporting Agent', 'Daily pending-bale report, weekly summary and monthly vendor yield')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);
UPDATE agents SET description = 'Raises max-wait and unusual-yield exceptions with a recommended action' WHERE code = 'EXCEPTION';
UPDATE agents SET description = 'Prepares small-lot and purchase-based payments, and proposes netting after a restart' WHERE code = 'PAYMENT_PREP';
UPDATE agents SET description = 'Loads Zoho report files from the intake folder / mailbox and alerts a person when a file fails' WHERE code = 'REPORT_INTAKE';
