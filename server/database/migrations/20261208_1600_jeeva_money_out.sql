-- =====================================================================
-- 20261208_1600_jeeva_money_out.sql  (owner: Jeeva – Money Out)
-- Extends ONLY Money Out tables so the flow FIFO → approval → release → paid
-- can be stored. Material In tables (vendors, purchase_bills, conversions …)
-- are not altered. schema.sql is not edited.
-- =====================================================================

-- ---------- fifo_runs: in-progress state + run statistics ----------
ALTER TABLE fifo_runs
  MODIFY status ENUM('RUNNING','COMPLETED','REVERSED','FAILED') NOT NULL DEFAULT 'RUNNING',
  ADD COLUMN finished_at       DATETIME     NULL AFTER run_at,
  ADD COLUMN groups_processed  INT UNSIGNED NOT NULL DEFAULT 0 AFTER scope,
  ADD COLUMN bills_touched     INT UNSIGNED NOT NULL DEFAULT 0 AFTER groups_processed,
  ADD COLUMN conversions_used  INT UNSIGNED NOT NULL DEFAULT 0 AFTER bills_touched,
  ADD COLUMN error_message     TEXT         NULL AFTER status,
  ADD KEY idx_runs_status (status, run_at);

-- ---------- payment_exceptions: severity, source rule, de-duplication ----------
ALTER TABLE payment_exceptions
  ADD COLUMN severity    ENUM('LOW','MEDIUM','HIGH') NOT NULL DEFAULT 'MEDIUM' AFTER type,
  ADD COLUMN rule_key    VARCHAR(40)  NULL AFTER severity,          -- business_rules.rule_key that triggered it
  ADD COLUMN dedupe_key  VARCHAR(100) NULL AFTER rule_key,          -- e.g. MAX_WAIT_EXCEEDED:bill:12
  ADD UNIQUE KEY uq_exc_dedupe (dedupe_key),
  ADD KEY idx_exc_type (type, status);

-- ---------- payments: approval stage before release ----------
ALTER TABLE payments
  MODIFY status ENUM('PENDING_APPROVAL','APPROVED','ON_HOLD','REJECTED','RELEASED','PAID') NOT NULL DEFAULT 'PENDING_APPROVAL',
  MODIFY released_by INT UNSIGNED NULL,
  MODIFY released_at TIMESTAMP NULL DEFAULT NULL,
  ADD COLUMN run_id          INT UNSIGNED  NULL AFTER bill_id,
  ADD COLUMN approved_amount DECIMAL(14,2) NULL AFTER amount,       -- set by full / partial approval
  ADD COLUMN created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD UNIQUE KEY uq_pay_run_bill (run_id, bill_id),                 -- one payment per bill per FIFO run
  ADD KEY idx_pay_status (status),
  ADD CONSTRAINT fk_pay_run FOREIGN KEY (run_id) REFERENCES fifo_runs(id);

-- ---------- approvals: can decide a payment OR an exception ----------
ALTER TABLE approvals
  MODIFY exception_id INT UNSIGNED NULL,
  ADD COLUMN payment_id INT UNSIGNED NULL AFTER exception_id,
  ADD KEY idx_appr_payment (payment_id),
  ADD CONSTRAINT fk_appr_payment FOREIGN KEY (payment_id) REFERENCES payments(id),
  ADD CONSTRAINT chk_appr_target CHECK (exception_id IS NOT NULL OR payment_id IS NOT NULL);
