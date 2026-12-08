# Database Schema – Material In (owner: Shipani)

MySQL 8, database `claritas_bale`, InnoDB, utf8mb4.
- `server/database/schema.sql` is the shared base.
- Changes go in `server/database/migrations/`, named `YYYYMMDDHHMM_<owner>_<description>.sql`. They run in name order, and each file runs once (it is recorded in `schema_migrations`).
- Material In's changes are in `202612081000_shipani_material_in.sql`.

```powershell
npm --prefix server run db:setup
```
This runs the migrations, then the seed. It is safe to re-run.

## Table ownership

| Table | Owner | Material In access |
|---|---|---|
| `users`, `roles` | Shipani (Settings) | read/write |
| `business_rules`, `business_rule_history` | Shipani (Settings) | read/write. Jeeva reads through `getConfirmedRules()` |
| `vendors` | Shipani | read/write |
| `purchase_bills` | Shipani (records). Jeeva moves the status after `PENDING` | write while `RECEIVED`/`PENDING` and not allocated/paid |
| `warehouses`, `machines`, `material_grades` | Shipani | read/write (grades are seeded) |
| `conversions`, `conversion_verifications` | Shipani | write until verified or allocated |
| `machine_downtimes` | Shipani | read/write |
| `uploaded_reports`, `uploaded_report_rows` | Shipani | read/write |
| `fifo_runs`, `allocations`, `payment_exceptions`, `approvals`, `payments` | Jeeva | **read only**, to lock bills and conversions |
| `agents`, `agent_runs`, `alerts` | Jeeva | none |
| `audit_logs` | shared, append-only | insert through `writeAudit()` |

## Relationships

```
roles 1─* users
warehouses 1─* machines
warehouses 1─* vendors (default)        material_grades 1─* vendors (default)
vendors 1─* purchase_bills *─1 warehouses / material_grades
uploaded_reports 1─* purchase_bills (report_id, when imported)
uploaded_reports 1─* conversions    (report_id, when imported)
uploaded_reports 1─* uploaded_report_rows (entity_id → bill or conversion id)
machines 1─* conversions *─1 warehouses / material_grades
conversions 1─* conversion_verifications
machines 1─* machine_downtimes
business_rules 1─* business_rule_history
conversions 1─* allocations *─1 purchase_bills      (Jeeva – FIFO)
purchase_bills 1─* payments                          (Jeeva)
```

## Material In tables (key columns)

### users
`id`, `name`, `email` (unique), **`phone`**, `password_hash` (bcrypt), `role_id → roles`, `is_active`, `last_login_at`.

### vendors
`vendor_code` (unique, upper-case), `name`, **`contact_person`**, `phone`, `email`, `address`, **`gst_number`**, `grade_id`, `warehouse_id`, `status` ACTIVE|INACTIVE. Vendors are never deleted.

### purchase_bills
`bill_no` (unique), `bill_date`, `vendor_id`, `warehouse_id`, `grade_id`, `received_qty`, `rejected_qty`, `rate_per_kg`, `remarks`, `report_id`, `status`.
- **Generated:** `accepted_qty = received_qty − rejected_qty`; `total_amount = accepted_qty × rate_per_kg`.
- Status: `RECEIVED, PENDING, PARTLY_BALED, ELIGIBLE, CONVERSION_PENDING, EXCEPTION, RELEASED, PAID, ON_HOLD`.
- Material In sets only `RECEIVED`/`PENDING`; the rest belong to Bale Payments.

### warehouses / machines
- **warehouses:** `code` (unique), `name`, `city`, **`address`**, `is_active`.
- **machines:**
  - Columns: **`code`** (unique; back-filled `M-00N` for existing rows), `name` (unique per warehouse), `warehouse_id`, **`machine_type`**, **`capacity_kg_per_hr`**, `is_active`.
  - A machine cannot move warehouse once it has conversions.

### conversions (Assemblies)
`conversion_no` (unique, auto `CNV-YYYYMMDD-###`), `conversion_date`, `warehouse_id`, **`machine_id`**, `grade_id`, `loose_qty`, `baled_qty`, **`operator_name`**, `note`, `recorded_by`, **`verified_by`**, **`verified_at`**, `report_id`.
- **Generated:** `yield_pct = baled_qty / loose_qty × 100`.
- Status (**changed**): `PENDING_VERIFICATION → VERIFIED`, or `→ FLAGGED → (edit) PENDING_VERIFICATION`.
  - The old values were `RECORDED/REJECTED`; the migration moves them to `PENDING_VERIFICATION`.
  - **FIFO should only use `VERIFIED` conversions** (Jeeva to confirm).
- **conversion_verifications:** history rows with `action` SUBMITTED, UPDATED, VERIFIED, FLAGGED or RESUBMITTED, plus `note`, `acted_by`, `acted_at`.

### machine_downtimes
`downtime_no` (`DT-YYYY-####`), `warehouse_id`, `machine_id`, `start_at`, `end_at`, `reason`, **`description`**, `status` ACTIVE|RESOLVED, `declared_by`, **`resolved_by`**, **`resolved_at`**, **`resolution_note`**. Periods on the same machine may not overlap.

### uploaded_reports / uploaded_report_rows
- **uploaded_reports:** `file_name`, `report_type` (ZOHO_PURCHASE|CONVERSION|OTHER), `source`, `file_hash` (SHA-256, unique, so the same file is never imported twice), **`stored_path`**, **`file_size`**, `total_rows`, **`valid_rows`**, `rejected_rows` (invalid), **`duplicate_rows`**, `imported_rows`, `validation_note`, `uploaded_by`, `uploaded_at`, **`processed_at`**.
- Status (**changed**): `UPLOADED → VALIDATING → VALIDATED | VALIDATION_FAILED → PROCESSED | PARTIALLY_PROCESSED`.
- **uploaded_report_rows:** `report_id`, `row_no`, `status` (VALID|INVALID|DUPLICATE|IMPORTED), `errors` (JSON array), `raw_data` (JSON), `entity_id`.
- Uploaded files are stored in `server/uploads/reports/` (gitignored).

### business_rules / business_rule_history
- **business_rules:** `rule_key` (unique), `label`, **`description`**, `value` (NULL until entered), `unit`, `status`, `updated_by`, **`confirmed_by`**, **`confirmed_at`**.
- Status (**changed**): `PENDING_CONFIRMATION | CONFIRMED`. Any value change returns the rule to `PENDING_CONFIRMATION`.
- **business_rule_history:** one row per change (`old_value`, `new_value`, `old_status`, `new_status`, `note`, `changed_by`, `changed_at`).

Seeded rules (all with an empty value): `SHRINKAGE_TOLERANCE_PCT`, `MAX_WAIT_DAYS`, `SMALL_LOT_KG`, `DOWNTIME_THRESHOLD_HRS`, `YIELD_MIN_PCT`, `YIELD_MAX_PCT`, `PARTIAL_PAY_PCT`. Re-running the seed never overwrites a value or status that an Admin has set.

## Status values that changed (tell Jeeva)
| Table | Old | New |
|---|---|---|
| `conversions.status` | RECORDED, VERIFIED, FLAGGED, REJECTED | PENDING_VERIFICATION, VERIFIED, FLAGGED |
| `uploaded_reports.status` | RECEIVED, LOADED, PARTIALLY_LOADED, REJECTED, DUPLICATE | UPLOADED, VALIDATING, VALIDATION_FAILED, VALIDATED, PARTIALLY_PROCESSED, PROCESSED |
| `business_rules.status` | PROPOSED, NOT_FINALIZED, TO_BE_CONFIGURED, CONFIRMED | PENDING_CONFIRMATION, CONFIRMED |

## Needs confirmation
- Rule values listed above: none has been assumed.
- Is `bill_no` unique globally (current) or per vendor?
- Should FIFO consume only `VERIFIED` conversions?
- Must the verifier differ from the recorder? This is not enforced today.
- Real Zoho export columns, to map onto the CSV templates.
