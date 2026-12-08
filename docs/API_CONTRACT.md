# API Contract – Material In (owner: Shipani)

Base URL: `/api` (Vite proxies `/api` → `http://localhost:5000` in development).
This file covers the endpoints owned by **Material In**. Bale Payments, System, Home and Audit endpoints are owned by Jeeva and documented separately.

## Conventions

### Authentication
Every endpoint below needs `Authorization: Bearer <JWT>` from `POST /api/auth/login`.
Roles: **ADMIN** (records data) and **MD** (approves, read-only on Material In). Unless stated, Material In endpoints are **ADMIN only**; an MD gets `403`.

### Response envelope
```json
{ "success": true,  "data": { ... }, "message": "Vendor created" }
{ "success": false, "message": "Rejected quantity cannot exceed received quantity",
  "details": { "rejected_qty": "Cannot exceed received quantity" } }
```
`details` (optional) maps a form field to its error, so the client can show it under the field.

### Status codes
| Code | Meaning |
|------|---------|
| 200 / 201 | OK / created |
| 400 | Validation failed, bad reference (unknown vendor, inactive machine…), invalid JSON |
| 401 | Missing / expired token |
| 403 | Role not allowed |
| 404 | Record not found |
| 409 | Conflict: duplicate (code, bill no, file hash), or record locked (allocated, paid, verified, already imported) |
| 503 | Database not reachable |

### Lists (paging, search, sort)
All list endpoints accept `page` (default 1), `pageSize` (default 20, max 100), `search`, `sort=<field>` and `order=asc|desc`, and return:
```json
{ "items": [ ... ], "page": 1, "pageSize": 20, "total": 134, "totalPages": 7 }
```
Dates are `YYYY-MM-DD`; date-times are `YYYY-MM-DD HH:mm:ss` in IST. Quantities are kg with 2 decimals; amounts are ₹ with 2 decimals.

---

## Settings › Users (`/users`)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/users` | `search` (name, email, phone), `role`, `status=active\|inactive`, sort `name\|email\|created_at\|last_login_at` | |
| GET | `/users/roles` | | `[{code, name}]` |
| GET | `/users/:id` | | |
| POST | `/users` | `name*`, `email*`, `phone`, `role*` (ADMIN\|MD), `password*` | Password ≥ 8 chars with a letter and a digit. Email unique → 409. |
| PUT | `/users/:id` | `name*`, `email*`, `phone`, `role*` | You cannot change your own role. |
| PATCH | `/users/:id/status` | `is_active*` (bool) | You cannot deactivate yourself; at least one active Admin must remain (409). |
| POST | `/users/:id/reset-password` | `password*` | |

## Settings › Business Rules (`/business-rules`)
No rule value is assumed. Every rule starts as `PENDING_CONFIRMATION` with an empty value, and **only `CONFIRMED` rules are used** by any calculation.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/business-rules` | | All rules with `value`, `unit`, `status`, `confirmed_by_name`, `confirmed_at` |
| GET | `/business-rules/:id` | | |
| GET | `/business-rules/:id/history` | | Every value/status change |
| PUT | `/business-rules/:id` | `value*` (number ≥ 0; ≤ 100 for % rules), `note` | Changing a value always puts the rule back to `PENDING_CONFIRMATION`. |
| PATCH | `/business-rules/:id/confirm` | `note` | 409 if no value or already confirmed. |

Server helper for other modules: `getConfirmedRules(['MAX_WAIT_DAYS', ...])` → `{ values: {KEY: number}, missing: [KEY] }`. Callers must handle `missing` (do not fall back to a default).

## Purchases › Vendors (`/vendors`)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/vendors` | `search` (name, code, phone, contact), `status`, `warehouse_id`, `grade_id`; sort `name\|vendor_code\|created_at` | |
| GET | `/vendors/:id` | | Includes `bill_count`, `billed_amount` |
| GET | `/vendors/:id/bills` | Same filters as `/bills` | |
| POST | `/vendors` | `vendor_code*` (A–Z, 0–9, `-`; stored upper-case; unique), `name*`, `contact_person`, `phone`, `email`, `address`, `gst_number` (GSTIN format), `grade_id`, `warehouse_id` | |
| PUT | `/vendors/:id` | Same as POST | |
| PATCH | `/vendors/:id/status` | `status*` = `ACTIVE\|INACTIVE` | There is no delete; inactive vendors cannot get new bills. |

## Purchases › Bills (`/bills`)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/bills` | `search` (bill no, vendor), `vendor_id`, `warehouse_id`, `grade_id`, `status`, `date_from`, `date_to`; sort `bill_date\|bill_no\|total_amount\|vendor` | Each row includes `accepted_qty`, `total_amount`, `allocated_qty` |
| GET | `/bills/:id` | | Bill + `allocations`, `payments`, `history` (audit before/after) and `lock` (null, or the reason it cannot be edited) |
| POST | `/bills` | `bill_no*` (unique), `bill_date*` (not in future), `vendor_id*`, `warehouse_id*`, `grade_id*`, `received_qty*` (> 0), `rejected_qty` (≥ 0, ≤ received; default 0), `rate_per_kg*` (> 0), `remarks` | Status starts `RECEIVED`. |
| PUT | `/bills/:id` | Same as POST | 409 when the bill has FIFO allocations or payments, or its status is past `PENDING`. |
| PATCH | `/bills/:id/rejected-quantity` | `rejected_qty*`, `reason*` | Same lock rules; audited with the reason. |

Calculated by MySQL (never sent by the client): `accepted_qty = received_qty − rejected_qty`, `total_amount = accepted_qty × rate_per_kg`.
Example: 1000 kg received, 50 rejected, ₹20/kg → 950 kg accepted, ₹19,000.

## Inventory › Warehouses, Machines, Stock
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/warehouses` | `search`, `status=active\|inactive` | |
| GET | `/warehouses/stock` | `warehouse_id` | Per warehouse × grade: `received` (Σ accepted), `converted_input`, `baled`, `verified_baled`, `flagged_input`, `available_loose` (= received − converted_input). Flagged conversions are excluded from converted/baled. |
| GET | `/warehouses/:id` | | Includes machines |
| POST / PUT | `/warehouses`, `/warehouses/:id` | `code*` (unique), `name*`, `city*`, `address` | |
| PATCH | `/warehouses/:id/status` | `is_active*` | |
| GET | `/machines` | `search`, `warehouse_id`, `status` | |
| GET | `/machines/:id` | | |
| POST / PUT | `/machines`, `/machines/:id` | `code*` (unique), `name*` (unique per warehouse), `warehouse_id*`, `machine_type`, `capacity_kg_per_hr` | A machine with conversions cannot move warehouse (409). |
| PATCH | `/machines/:id/status` | `is_active*` | |
| GET | `/lookups` | | **ADMIN + MD.** Active warehouses, grades, vendors, machines for dropdowns |
| GET | `/lookups/grades` | | **ADMIN + MD** |

## Inventory › Assemblies / Conversions (`/assemblies`, alias `/conversions`)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/assemblies` | `search` (no, operator, machine), `warehouse_id`, `machine_id`, `grade_id`, `status`, `date_from`, `date_to`; sort `conversion_date\|yield_pct\|loose_qty` | Response adds `yield_rules` and per-row `yield_flag` |
| GET | `/assemblies/:id` | | Plus `verifications` history, `allocated` flag, `yield_check` |
| POST | `/assemblies` | `conversion_no` (blank → `CNV-YYYYMMDD-###`), `conversion_date*` (not future), `warehouse_id*`, `machine_id*` (active, in that warehouse), `grade_id*`, `loose_qty*` (> 0), `baled_qty*` (> 0, ≤ loose), `operator_name*`, `note` | Status `PENDING_VERIFICATION`. 409 on duplicate number, or same date + machine + grade + quantities. |
| PUT | `/assemblies/:id` | Same + `change_note` | Not if `VERIFIED` or allocated by FIFO. Editing a `FLAGGED` one resubmits it to `PENDING_VERIFICATION`. |
| PATCH | `/assemblies/:id/verify` | `note` | From `PENDING_VERIFICATION` or `FLAGGED`. |
| PATCH | `/assemblies/:id/flag` | `note*` (reason, ≥ 3 chars) | Not if allocated. |

`yield_pct = baled_qty / loose_qty × 100` (generated in MySQL). `yield_check` returns `RULE_NOT_CONFIRMED` until `YIELD_MIN_PCT` and `YIELD_MAX_PCT` are confirmed; it never assumes a range.

## Inventory › Machine Downtime (`/downtimes`)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/downtimes` | `search`, `warehouse_id`, `machine_id`, `status=ACTIVE\|RESOLVED`, `date_from`, `date_to` | Rows include `duration_minutes` (to now while active) |
| GET | `/downtimes/:id` | | |
| POST | `/downtimes` | `machine_id*`, `start_at*` (not future), `end_at` (after start, not future), `reason*`, `description` | Number `DT-YYYY-####`. With `end_at` it is saved as `RESOLVED`. 409 if it overlaps another downtime on the same machine. |
| PUT | `/downtimes/:id` | `start_at*`, `end_at`, `reason*`, `description` | Machine cannot change. Active ones must be ended with resolve. |
| PATCH | `/downtimes/:id/resolve` | `end_at` (default now), `resolution_note` | |

Recording downtime does not change bills or payments. Using it for payment exceptions is Jeeva's module and needs the confirmed `DOWNTIME_THRESHOLD_HRS`.

## Documents › Uploaded Reports (`/uploaded-reports`, alias `/reports`)
Flow: **upload** (auto-validates) → review rows → **import** valid rows (one transaction). Nothing reaches bills or conversions before import.

| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/uploaded-reports` | `search` (file name), `type=PURCHASE\|CONVERSION`, `status` | |
| GET | `/uploaded-reports/templates/:type` | | CSV template download |
| GET | `/uploaded-reports/:id` | | Counts, status, `validation_note` |
| GET | `/uploaded-reports/:id/rows` | `status=VALID\|INVALID\|DUPLICATE\|IMPORTED`, paging (default 50) | `raw_data`, `errors[]`, `entity_id` |
| GET | `/uploaded-reports/:id/file` | | Original file |
| POST | `/uploaded-reports/upload` | multipart: `file*` (.csv, ≤ 5 MB, ≤ 5000 rows), `report_type*` | 409 if the identical file (SHA-256) was uploaded before. |
| POST | `/uploaded-reports/:id/validate` | | Re-run after fixing master data. 409 if already imported. |
| POST | `/uploaded-reports/:id/import` | | Only when `VALIDATED`. Rows are re-validated inside the import; result `PROCESSED` or `PARTIALLY_PROCESSED`. A report imports once. |

CSV columns (header names are case/space-insensitive; dates `YYYY-MM-DD`, `DD-MM-YYYY` or `DD/MM/YYYY`):
- **PURCHASE:** `bill_no, bill_date, vendor_code, warehouse_code, grade_code, received_qty, rejected_qty, rate_per_kg, remarks`
- **CONVERSION:** `conversion_no, conversion_date, warehouse_code, machine_code, grade_code, loose_qty, baled_qty, operator_name, remarks`

Each row is validated with the same rules as the manual form. A row is `DUPLICATE` when its number already exists in the database or earlier in the same file.

---

## Needs confirmation (not invented)
| Item | Current behaviour |
|---|---|
| Values of `SHRINKAGE_TOLERANCE_PCT`, `MAX_WAIT_DAYS`, `SMALL_LOT_KG`, `DOWNTIME_THRESHOLD_HRS`, `YIELD_MIN_PCT`, `YIELD_MAX_PCT`, `PARTIAL_PAY_PCT` | Empty and `PENDING_CONFIRMATION`; nothing uses them until an Admin enters and confirms a value |
| Is `bill_no` unique globally or per vendor? | Globally unique (from the base schema) |
| Must the verifier of a conversion be a different user from the recorder? | Not enforced |
| Can MD view Material In screens read-only? | Only `/lookups` is open to MD |
| Zoho export column names | Templates above are our own format; map to the real Zoho export once a sample is shared |
