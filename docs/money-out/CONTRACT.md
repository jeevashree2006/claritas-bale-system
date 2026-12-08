# Money Out – shared contract (owner: Jeeva)

Every Money Out module (FIFO, Exceptions, Approvals, Payment List, Agents, Audit Logs, Dashboard)
follows this file so the flow works end to end. Material In (Vendors, Bills, Inventory, Documents,
Users, Business Rules) belongs to Shipani and is **read-only** for Money Out.

## 1. The flow

```
conversions (baled kg, Material In)
      │  FIFO run  (per warehouse + grade, oldest bill first)
      ▼
allocations  ──►  payments  status PENDING_APPROVAL      purchase_bills.status → PARTLY_BALED / ELIGIBLE
                     │
   Exceptions agent  │  open/on-hold exception on the bill blocks FIFO and release
                     ▼
               Approvals   APPROVE_FULL / APPROVE_PARTIAL (≤ amount) / HOLD / REJECT  (reason required except full)
                     │       → payments.status APPROVED (approved_amount) / ON_HOLD / REJECTED
                     ▼
              Payment List  RELEASE (APPROVED only, once) → RELEASED, allocations.is_locked = 1, bill → RELEASED
                            MARK PAID (RELEASED only, zoho ref required) → PAID, bill → PAID
```

## 2. Status values

Import from `server/src/modules/bale-payments/shared/constants.js` – never type them as strings.

| Table.column | Values |
|---|---|
| payments.status | PENDING_APPROVAL → APPROVED / ON_HOLD / REJECTED → RELEASED → PAID |
| approvals.decision | APPROVE_FULL, APPROVE_PARTIAL, HOLD, REJECT (one row per decision; `payment_id` or `exception_id`) |
| fifo_runs.status | RUNNING → COMPLETED / FAILED |
| payment_exceptions.status | OPEN → ON_HOLD / APPROVED_FULL / APPROVED_PARTIAL / REJECTED |
| purchase_bills.status (Money Out may set) | PARTLY_BALED, ELIGIBLE (FIFO), ON_HOLD (hold), RELEASED, PAID |

Rules:
- ON_HOLD payments can be decided again; REJECTED is final.
- Only APPROVED can be released; release is a single conditional UPDATE (`WHERE status = 'APPROVED'`) so it cannot happen twice.
- Released/paid allocations (`is_locked = 1`) are never re-allocated or changed.
- A FIFO run never allocates beyond a bill's `accepted_qty` minus already allocated kg, nor beyond a conversion's `baled_qty` minus already allocated kg.
- FIFO skips bills with an exception in OPEN / ON_HOLD, and bills in ON_HOLD / RELEASED / PAID / EXCEPTION / ELIGIBLE (fully allocated).
- FIFO skips conversions with an exception in OPEN / ON_HOLD (e.g. unusual yield) until it is approved.
- Approving an exception (APPROVED_FULL / APPROVED_PARTIAL) unblocks its bill/conversion for the next FIFO run; REJECTED keeps it blocked.
- Thresholds come from `business_rules` via `getBusinessRules()`. A rule with no value is "not configured" → that check is skipped and reported, never defaulted.

## 3. Shared helpers (do not fork – import)

Server:
- `bale-payments/shared/constants.js` – statuses, agent codes, FIFO lock name, `round2`.
- `bale-payments/shared/db-helpers.js` – `withTransaction`, `parsePaging`/`paged`, `tempRef`/`finalizeRef`, `getBusinessRules`, `auditActor`.
- `system/agent-activity.service.js` – `startAgentRun`, `finishAgentRun`, `createAlert`.
- `audit/audit.service.js` – existing `writeAudit` (use for every financial action).

Client (`client/src/modules/bale-payments/shared/`):
- `format.js`, `StatusBadge.jsx`, `usePagedList.js`, `Pagination.jsx`, `ConfirmDialog.jsx`, `exportCsv.js`, `shared.css` (classes prefixed `mo-`).

API conventions: `{ success, data, message }` via `ok()`; errors via `ApiError`; list endpoints return
`{ rows, total, page, pageSize }`; every route uses `authenticate` + `authorize(...)`; writes are ADMIN only.

## 4. File ownership (avoids merge conflicts)

Each module only creates/edits files in its row. Nobody edits shared files (schema.sql, routes/index.js,
config/modules.js, App.jsx, ui-kit/, ModuleScreen, theme.css, seed.js, package.json) or the shared helpers above.

| Module | Server files | Client files |
|---|---|---|
| FIFO Allocation | `bale-payments/fifo.routes.js`, `fifo.controller.js`, `fifo.service.js` | `modules/bale-payments/FifoAllocationPage.jsx`, `modules/bale-payments/fifo/*` |
| Exceptions + Approvals | `bale-payments/approvals.routes.js`, `approvals.controller.js`, `approvals.service.js`, `exceptions.controller.js`, `exceptions.service.js` | `modules/bale-payments/ApprovalsPage.jsx`, `modules/bale-payments/approvals/*` |
| Payment List | `bale-payments/payments.routes.js`, `payments.controller.js`, `payments.service.js` | `modules/bale-payments/PaymentListPage.jsx`, `modules/bale-payments/payments/*` |
| Agents & Alerts | `system/agents.routes.js`, `agent-runs.routes.js`, `agents.controller.js`, `agents.service.js`, `alerts.routes.js` | `modules/system/AgentMonitoringPage.jsx`, `modules/system/agents/*` |
| Audit Logs | `audit/audit.routes.js`, `audit.controller.js` (keep `audit.service.js` unchanged) | `modules/system/AuditLogsPage.jsx`, `modules/system/audit/*` |
| Dashboard | `home/money-out-summary.routes.js` + one `router.use` line in `home/dashboard.routes.js` | `modules/home/money-out/*`, small inserts in `AdminDashboard.jsx` / `MdDashboard.jsx` |

URLs (already mounted in routes/index.js – no change needed there):
`/api/fifo-runs`, `/api/approvals` (+ `/api/approvals/exceptions`), `/api/payments`, `/api/agents`
(+ `/api/agents/runs`, `/api/agents/alerts`), `/api/audit-logs`, `/api/dashboard` (+ `/api/dashboard/money-out`).

## 5. Demo data

`node server/database/seed-demo.js` (and `--clean`). Vendors DEMO-P / DEMO-Q / DEMO-R, bills DEMO-B-001…007,
conversions DEMO-C-001…004, downtime DEMO-DT-001. Expected FIFO result:

| Bill | WH / grade | Accepted kg | Allocated kg | Why |
|---|---|---|---|---|
| DEMO-B-001 (P) | WH-01 OCC | 6000 | 6000 | oldest OCC bill, filled first |
| DEMO-B-002 (Q) | WH-01 OCC | 4000 | 2600 | partial – OCC stock 8600 runs out |
| DEMO-B-003 (R) | WH-01 OCC | 3000 | 0 | newest – nothing left |
| DEMO-B-004 (Q) | WH-02 MIX | 5000 | 3100* | other warehouse handled separately |
| DEMO-B-005 (P) | WH-02 MIX | 2500 | 0 | no MIX stock left |
| DEMO-B-006 (R) | WH-01 PET | 1200 | 1200 | other grade handled separately; 200 kg PET left over |
| DEMO-B-007 (P) | WH-03 HDPE | 400 | 0 | no HDPE conversion; small lot; machine down |

\* Expected when FIFO runs on fresh demo data before the Exceptions agent. With the seeded rules (MAX_WAIT_DAYS 15,
SMALL_LOT_KG 500, YIELD 85–100 %): if FIFO runs first, the Exceptions agent then flags DEMO-B-002/004/005 (still not fully
allocated, older than 15 days). If the Exceptions agent runs first, DEMO-B-001/002/004/005/006 get MAX_WAIT_EXCEEDED
(DEMO-B-003 is only 13 days old), DEMO-B-007 gets SMALL_LOT and MACHINE_DOWNTIME is reported as "rule not configured"
(DOWNTIME_GRACE_HRS has no value), DEMO-C-003 gets UNUSUAL_YIELD (77.5 % < YIELD_MIN_PCT 85) – and FIFO then skips those
bills/conversions until an approver decides.

**Nothing is committed or pushed by the module sessions** – Jeeva reviews and commits.
