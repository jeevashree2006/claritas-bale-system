-- =====================================================================
-- Claritas – Bale-Based Payment Automation : database foundation
-- MySQL 8.0+   |   charset utf8mb4   |   all tables InnoDB
-- Run with:  npm run db:migrate   (safe to re-run: CREATE TABLE IF NOT EXISTS)
-- Changes after the first release go in database/migrations/NNN_description.sql
-- =====================================================================

-- ---------- Access control ----------
CREATE TABLE IF NOT EXISTS roles (
  id            TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code          VARCHAR(20)  NOT NULL UNIQUE,          -- ADMIN, MD
  name          VARCHAR(60)  NOT NULL,
  description   VARCHAR(255) NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(120) NOT NULL,
  email          VARCHAR(160) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NOT NULL,
  role_id        TINYINT UNSIGNED NOT NULL,
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,
  last_login_at  DATETIME     NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Master data ----------
CREATE TABLE IF NOT EXISTS warehouses (
  id          SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(10)  NOT NULL UNIQUE,            -- WH-01
  name        VARCHAR(100) NOT NULL,
  city        VARCHAR(100) NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS machines (
  id            SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  warehouse_id  SMALLINT UNSIGNED NOT NULL,
  name          VARCHAR(100) NOT NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  UNIQUE KEY uq_machine (warehouse_id, name),
  CONSTRAINT fk_machines_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS material_grades (
  id          SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(10)  NOT NULL UNIQUE,            -- OCC, MIX, PET, HDPE
  name        VARCHAR(100) NOT NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendors (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendor_code      VARCHAR(20)  NOT NULL UNIQUE,
  name             VARCHAR(160) NOT NULL,
  phone            VARCHAR(20)  NULL,
  email            VARCHAR(160) NULL,
  address          VARCHAR(255) NULL,
  grade_id         SMALLINT UNSIGNED NULL,
  warehouse_id     SMALLINT UNSIGNED NULL,
  status           ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  zoho_contact_id  VARCHAR(40)  NULL,
  created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_vendors_wh (warehouse_id),
  CONSTRAINT fk_vendors_grade FOREIGN KEY (grade_id) REFERENCES material_grades(id),
  CONSTRAINT fk_vendors_wh    FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Documents (report intake) ----------
CREATE TABLE IF NOT EXISTS uploaded_reports (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  file_name        VARCHAR(200) NOT NULL,
  report_type      ENUM('ZOHO_PURCHASE','CONVERSION','OTHER') NOT NULL,
  source           ENUM('ZOHO_BOOKS','ZOHO_INVENTORY','MANUAL_UPLOAD') NOT NULL,
  file_hash        CHAR(64)     NULL,                  -- detects duplicate reports
  report_date      DATE         NULL,
  total_rows       INT UNSIGNED NOT NULL DEFAULT 0,
  loaded_rows      INT UNSIGNED NOT NULL DEFAULT 0,
  rejected_rows    INT UNSIGNED NOT NULL DEFAULT 0,
  status           ENUM('RECEIVED','LOADED','PARTIALLY_LOADED','REJECTED','DUPLICATE') NOT NULL DEFAULT 'RECEIVED',
  validation_note  TEXT         NULL,
  uploaded_by      INT UNSIGNED NULL,                  -- NULL when loaded by an agent
  uploaded_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_report_hash (file_hash),
  CONSTRAINT fk_reports_user FOREIGN KEY (uploaded_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Purchases ----------
CREATE TABLE IF NOT EXISTS purchase_bills (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bill_no        VARCHAR(30)   NOT NULL UNIQUE,
  vendor_id      INT UNSIGNED  NOT NULL,
  bill_date      DATE          NOT NULL,
  warehouse_id   SMALLINT UNSIGNED NOT NULL,
  grade_id       SMALLINT UNSIGNED NOT NULL,
  received_qty   DECIMAL(12,2) NOT NULL,
  rejected_qty   DECIMAL(12,2) NOT NULL DEFAULT 0,
  accepted_qty   DECIMAL(12,2) AS (received_qty - rejected_qty) STORED,
  rate_per_kg    DECIMAL(10,2) NOT NULL,
  total_amount   DECIMAL(14,2) AS ((received_qty - rejected_qty) * rate_per_kg) STORED,
  status         ENUM('RECEIVED','PENDING','PARTLY_BALED','ELIGIBLE','CONVERSION_PENDING','EXCEPTION','RELEASED','PAID','ON_HOLD') NOT NULL DEFAULT 'RECEIVED',
  hold_reason    VARCHAR(255)  NULL,
  zoho_bill_id   VARCHAR(40)   NULL,
  report_id      INT UNSIGNED  NULL,
  remarks        VARCHAR(255)  NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_bills_fifo (warehouse_id, grade_id, bill_date),   -- FIFO ordering per warehouse + grade
  KEY idx_bills_vendor (vendor_id),
  CONSTRAINT chk_bill_qty CHECK (received_qty > 0 AND rejected_qty >= 0 AND rejected_qty <= received_qty),
  CONSTRAINT fk_bills_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  CONSTRAINT fk_bills_wh     FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_bills_grade  FOREIGN KEY (grade_id) REFERENCES material_grades(id),
  CONSTRAINT fk_bills_report FOREIGN KEY (report_id) REFERENCES uploaded_reports(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Inventory ----------
CREATE TABLE IF NOT EXISTS conversions (               -- Assemblies: loose material → bales
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversion_no    VARCHAR(30)   NOT NULL UNIQUE,
  conversion_date  DATE          NOT NULL,
  warehouse_id     SMALLINT UNSIGNED NOT NULL,
  grade_id         SMALLINT UNSIGNED NOT NULL,
  loose_qty        DECIMAL(12,2) NOT NULL,
  baled_qty        DECIMAL(12,2) NOT NULL,
  yield_pct        DECIMAL(6,2)  AS (ROUND(baled_qty / loose_qty * 100, 2)) STORED,
  status           ENUM('RECORDED','VERIFIED','FLAGGED','REJECTED') NOT NULL DEFAULT 'RECORDED',
  recorded_by      INT UNSIGNED  NULL,
  report_id        INT UNSIGNED  NULL,
  note             VARCHAR(255)  NULL,
  created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_conv_fifo (warehouse_id, grade_id, conversion_date),
  CONSTRAINT chk_conv_qty CHECK (loose_qty > 0 AND baled_qty > 0 AND baled_qty <= loose_qty),
  CONSTRAINT fk_conv_wh     FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_conv_grade  FOREIGN KEY (grade_id) REFERENCES material_grades(id),
  CONSTRAINT fk_conv_user   FOREIGN KEY (recorded_by) REFERENCES users(id),
  CONSTRAINT fk_conv_report FOREIGN KEY (report_id) REFERENCES uploaded_reports(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS machine_downtimes (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  downtime_no   VARCHAR(20)  NOT NULL UNIQUE,
  warehouse_id  SMALLINT UNSIGNED NOT NULL,
  machine_id    SMALLINT UNSIGNED NOT NULL,
  start_at      DATETIME     NOT NULL,
  end_at        DATETIME     NULL,                     -- NULL while the machine is down
  reason        VARCHAR(255) NOT NULL,
  status        ENUM('ACTIVE','RESOLVED') NOT NULL DEFAULT 'ACTIVE',
  declared_by   INT UNSIGNED NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_dt_wh (warehouse_id, start_at),
  CONSTRAINT fk_dt_wh      FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_dt_machine FOREIGN KEY (machine_id) REFERENCES machines(id),
  CONSTRAINT fk_dt_user    FOREIGN KEY (declared_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Bale Payments ----------
CREATE TABLE IF NOT EXISTS fifo_runs (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_no        VARCHAR(20)   NOT NULL UNIQUE,
  run_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  run_by        INT UNSIGNED  NULL,                    -- NULL for scheduled runs
  scope         VARCHAR(120)  NOT NULL DEFAULT 'ALL',
  total_qty     DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_amount  DECIMAL(14,2) NOT NULL DEFAULT 0,
  status        ENUM('COMPLETED','REVERSED','FAILED') NOT NULL DEFAULT 'COMPLETED',
  CONSTRAINT fk_runs_user FOREIGN KEY (run_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS allocations (               -- one row per (conversion → bill) slice
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id         INT UNSIGNED  NOT NULL,
  conversion_id  INT UNSIGNED  NOT NULL,
  bill_id        INT UNSIGNED  NOT NULL,
  qty            DECIMAL(12,2) NOT NULL,
  rate_per_kg    DECIMAL(10,2) NOT NULL,
  amount         DECIMAL(14,2) AS (qty * rate_per_kg) STORED,
  is_locked      TINYINT(1)    NOT NULL DEFAULT 0,      -- set when payment is released
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_alloc_bill (bill_id),
  KEY idx_alloc_conv (conversion_id),
  CONSTRAINT chk_alloc_qty CHECK (qty > 0),
  CONSTRAINT fk_alloc_run  FOREIGN KEY (run_id) REFERENCES fifo_runs(id),
  CONSTRAINT fk_alloc_conv FOREIGN KEY (conversion_id) REFERENCES conversions(id),
  CONSTRAINT fk_alloc_bill FOREIGN KEY (bill_id) REFERENCES purchase_bills(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_exceptions (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exception_no      VARCHAR(20)   NOT NULL UNIQUE,
  type              ENUM('MAX_WAIT_EXCEEDED','SMALL_LOT','MISSING_CONVERSION','MACHINE_DOWNTIME','UNUSUAL_YIELD','QUALITY_DEDUCTION','DUPLICATE_CONVERSION','SUSPICIOUS_TRANSACTION') NOT NULL,
  bill_id           INT UNSIGNED  NULL,
  conversion_id     INT UNSIGNED  NULL,
  warehouse_id      SMALLINT UNSIGNED NULL,
  qty               DECIMAL(12,2) NOT NULL DEFAULT 0,
  amount            DECIMAL(14,2) NOT NULL DEFAULT 0,
  reason            TEXT          NOT NULL,
  suggested_action  VARCHAR(255)  NULL,
  status            ENUM('OPEN','ON_HOLD','APPROVED_FULL','APPROVED_PARTIAL','REJECTED') NOT NULL DEFAULT 'OPEN',
  raised_by_agent   VARCHAR(40)   NULL,
  created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_exc_status (status),
  CONSTRAINT fk_exc_bill FOREIGN KEY (bill_id) REFERENCES purchase_bills(id),
  CONSTRAINT fk_exc_conv FOREIGN KEY (conversion_id) REFERENCES conversions(id),
  CONSTRAINT fk_exc_wh   FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS approvals (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  approval_ref  VARCHAR(20)   NOT NULL UNIQUE,
  exception_id  INT UNSIGNED  NOT NULL,
  decision      ENUM('APPROVE_FULL','APPROVE_PARTIAL','HOLD','REJECT') NOT NULL,
  amount        DECIMAL(14,2) NOT NULL DEFAULT 0,
  reason        TEXT          NOT NULL,                 -- mandatory for every decision
  decided_by    INT UNSIGNED  NOT NULL,
  decided_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_appr_exc  FOREIGN KEY (exception_id) REFERENCES payment_exceptions(id),
  CONSTRAINT fk_appr_user FOREIGN KEY (decided_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (                  -- prepared here, executed by Finance in Zoho Books
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payment_ref       VARCHAR(20)   NOT NULL UNIQUE,
  bill_id           INT UNSIGNED  NOT NULL,
  basis             ENUM('FIFO','EXCEPTION') NOT NULL,
  qty               DECIMAL(12,2) NOT NULL,
  amount            DECIMAL(14,2) NOT NULL,
  approval_id       INT UNSIGNED  NULL,
  status            ENUM('RELEASED','PAID') NOT NULL DEFAULT 'RELEASED',
  released_by       INT UNSIGNED  NOT NULL,
  released_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  zoho_payment_ref  VARCHAR(40)   NULL,
  paid_by           INT UNSIGNED  NULL,
  paid_at           DATETIME      NULL,
  KEY idx_pay_bill (bill_id),
  CONSTRAINT fk_pay_bill     FOREIGN KEY (bill_id) REFERENCES purchase_bills(id),
  CONSTRAINT fk_pay_approval FOREIGN KEY (approval_id) REFERENCES approvals(id),
  CONSTRAINT fk_pay_released FOREIGN KEY (released_by) REFERENCES users(id),
  CONSTRAINT fk_pay_paid     FOREIGN KEY (paid_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Settings ----------
CREATE TABLE IF NOT EXISTS business_rules (
  id          SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rule_key    VARCHAR(40)  NOT NULL UNIQUE,
  label       VARCHAR(100) NOT NULL,
  value       VARCHAR(40)  NULL,                       -- NULL = not set yet
  unit        VARCHAR(20)  NULL,
  status      ENUM('PROPOSED','NOT_FINALIZED','TO_BE_CONFIGURED','CONFIRMED') NOT NULL DEFAULT 'PROPOSED',
  note        VARCHAR(255) NULL,
  updated_by  INT UNSIGNED NULL,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_rules_user FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- System (AI agents, alerts, audit) ----------
CREATE TABLE IF NOT EXISTS agents (
  id           TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code         VARCHAR(30)  NOT NULL UNIQUE,
  name         VARCHAR(80)  NOT NULL,
  description  VARCHAR(255) NULL,
  is_enabled   TINYINT(1)   NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_runs (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agent_id          TINYINT UNSIGNED NOT NULL,
  started_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at       DATETIME     NULL,
  status            ENUM('RUNNING','SUCCESS','WARNING','FAILED') NOT NULL DEFAULT 'RUNNING',
  tasks_completed   INT UNSIGNED NOT NULL DEFAULT 0,
  alerts_generated  INT UNSIGNED NOT NULL DEFAULT 0,
  summary           TEXT         NULL,
  error_message     TEXT         NULL,
  reviewed_by       INT UNSIGNED NULL,                 -- MD review of agent work
  reviewed_at       DATETIME     NULL,
  review_note       VARCHAR(255) NULL,
  KEY idx_runs_agent (agent_id, started_at),
  CONSTRAINT fk_runs_agent    FOREIGN KEY (agent_id) REFERENCES agents(id),
  CONSTRAINT fk_runs_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alerts (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agent_run_id     INT UNSIGNED NULL,
  level            ENUM('INFO','WARNING','CRITICAL') NOT NULL DEFAULT 'WARNING',
  warehouse_id     SMALLINT UNSIGNED NULL,
  message          VARCHAR(500) NOT NULL,
  acknowledged_by  INT UNSIGNED NULL,
  acknowledged_at  DATETIME     NULL,
  created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_alert_run  FOREIGN KEY (agent_run_id) REFERENCES agent_runs(id),
  CONSTRAINT fk_alert_wh   FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_alert_user FOREIGN KEY (acknowledged_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (                -- append-only
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_type      ENUM('USER','AGENT','SYSTEM') NOT NULL DEFAULT 'USER',
  actor_id        INT UNSIGNED NULL,
  actor_name      VARCHAR(120) NOT NULL,
  action          VARCHAR(60)  NOT NULL,
  entity_type     VARCHAR(40)  NULL,
  entity_id       VARCHAR(40)  NULL,
  previous_value  TEXT         NULL,
  new_value       TEXT         NULL,
  created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
