import { Router } from 'express';
import { query } from '../../config/db.js';
import { ROLES } from '../../config/roles.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { ok, asyncHandler } from '../../utils/http.js';
import {
  PAYMENT_STATUS,
  FIFO_CONVERSION_STATUSES,
  BLOCKING_EXCEPTION_STATUSES,
  round2,
} from '../bale-payments/shared/constants.js';

/**
 * Home › Dashboard – Money Out numbers (owner: Jeeva). Mounted at /api/dashboard/money-out.
 * Read-only, ADMIN + MD. Every number comes from SQL – nothing is hardcoded.
 */
const router = Router();
router.use(authenticate, authorize(ROLES.ADMIN, ROLES.MD));

const PENDING_PAYMENT_STATUSES = [PAYMENT_STATUS.PENDING_APPROVAL, PAYMENT_STATUS.ON_HOLD];
const ph = (list) => list.map(() => '?').join(',');
const num = (v) => round2(Number(v) || 0);
const int = (v) => Number(v) || 0;

/** GET /summary – headline Money Out KPIs */
router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const [row] = await query(
      `SELECT
         (SELECT COALESCE(SUM(total_amount), 0) FROM purchase_bills)                                   AS totalPurchaseAmount,
         (SELECT COUNT(*) FROM purchase_bills)                                                         AS purchaseBillCount,
         (SELECT COALESCE(SUM(amount), 0) FROM allocations)                                            AS totalAllocatedAmount,
         (SELECT COALESCE(SUM(qty), 0) FROM allocations)                                               AS totalAllocatedKg,
         (SELECT COUNT(*) FROM payments WHERE status IN (${ph(PENDING_PAYMENT_STATUSES)}))              AS pendingApprovalCount,
         (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status IN (${ph(PENDING_PAYMENT_STATUSES)})) AS pendingApprovalAmount,
         (SELECT COUNT(*) FROM payments WHERE status = ?)                                              AS approvedCount,
         (SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) FROM payments WHERE status = ?)   AS approvedAmount,
         (SELECT COUNT(*) FROM payments WHERE status = ?)                                              AS releasedCount,
         (SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) FROM payments WHERE status = ?)   AS releasedAmount,
         (SELECT COUNT(*) FROM payments WHERE status = ?)                                              AS paidCount,
         (SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) FROM payments WHERE status = ?)   AS paidAmount,
         (SELECT COUNT(*) FROM payment_exceptions WHERE status IN (${ph(BLOCKING_EXCEPTION_STATUSES)})) AS pendingExceptionCount,
         (SELECT COALESCE(SUM(amount), 0) FROM payment_exceptions WHERE status IN (${ph(BLOCKING_EXCEPTION_STATUSES)})) AS pendingExceptionAmount,
         (SELECT COUNT(*) FROM audit_logs)                                                             AS auditEntries`,
      [
        ...PENDING_PAYMENT_STATUSES,
        ...PENDING_PAYMENT_STATUSES,
        PAYMENT_STATUS.APPROVED, PAYMENT_STATUS.APPROVED,
        PAYMENT_STATUS.RELEASED, PAYMENT_STATUS.RELEASED,
        PAYMENT_STATUS.PAID, PAYMENT_STATUS.PAID,
        ...BLOCKING_EXCEPTION_STATUSES,
        ...BLOCKING_EXCEPTION_STATUSES,
      ],
    );

    const levels = await query(
      'SELECT level, COUNT(*) AS cnt FROM alerts WHERE acknowledged_at IS NULL GROUP BY level',
    );
    const byLevel = { INFO: 0, WARNING: 0, CRITICAL: 0 };
    levels.forEach((l) => { byLevel[l.level] = int(l.cnt); });

    const [lastRun] = await query(
      `SELECT run_no AS ref, run_at AS runAt, finished_at AS finishedAt, status, total_qty AS totalQty, total_amount AS totalAmount
         FROM fifo_runs ORDER BY run_at DESC, id DESC LIMIT 1`,
    );

    ok(res, {
      totalPurchase: { amount: num(row.totalPurchaseAmount), count: int(row.purchaseBillCount) },
      totalAllocated: { amount: num(row.totalAllocatedAmount), kg: num(row.totalAllocatedKg) },
      pendingApprovals: { count: int(row.pendingApprovalCount), amount: num(row.pendingApprovalAmount) },
      approved: { count: int(row.approvedCount), amount: num(row.approvedAmount) },
      released: { count: int(row.releasedCount), amount: num(row.releasedAmount) },
      completed: { count: int(row.paidCount), amount: num(row.paidAmount) },
      pendingExceptions: { count: int(row.pendingExceptionCount), amount: num(row.pendingExceptionAmount) },
      agentAlerts: { count: byLevel.INFO + byLevel.WARNING + byLevel.CRITICAL, byLevel },
      auditEntries: int(row.auditEntries),
      lastFifoRun: lastRun || null,
    });
  }),
);

/** GET /eligibility – per warehouse: baled kg, allocated kg, eligible ₹ (APPROVED), pending ₹ */
router.get(
  '/eligibility',
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT w.id, w.code, w.name,
              COALESCE(c.baledKg, 0)     AS baledKg,
              COALESCE(a.allocatedKg, 0) AS allocatedKg,
              COALESCE(p.eligibleAmount, 0) AS eligibleAmount,
              COALESCE(p.pendingAmount, 0)  AS pendingAmount
         FROM warehouses w
         LEFT JOIN (SELECT warehouse_id, SUM(baled_qty) AS baledKg
                      FROM conversions WHERE status IN (${ph(FIFO_CONVERSION_STATUSES)})
                     GROUP BY warehouse_id) c ON c.warehouse_id = w.id
         LEFT JOIN (SELECT b.warehouse_id, SUM(al.qty) AS allocatedKg
                      FROM allocations al JOIN purchase_bills b ON b.id = al.bill_id
                     GROUP BY b.warehouse_id) a ON a.warehouse_id = w.id
         LEFT JOIN (SELECT b.warehouse_id,
                           SUM(CASE WHEN pm.status = ? THEN COALESCE(pm.approved_amount, pm.amount) ELSE 0 END) AS eligibleAmount,
                           SUM(CASE WHEN pm.status IN (${ph(PENDING_PAYMENT_STATUSES)}) THEN pm.amount ELSE 0 END) AS pendingAmount
                      FROM payments pm JOIN purchase_bills b ON b.id = pm.bill_id
                     GROUP BY b.warehouse_id) p ON p.warehouse_id = w.id
        WHERE w.is_active = 1 OR c.baledKg IS NOT NULL OR a.allocatedKg IS NOT NULL OR p.warehouse_id IS NOT NULL
        ORDER BY w.code`,
      [...FIFO_CONVERSION_STATUSES, PAYMENT_STATUS.APPROVED, ...PENDING_PAYMENT_STATUSES],
    );
    ok(
      res,
      rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        baledKg: num(r.baledKg),
        allocatedKg: num(r.allocatedKg),
        eligibleAmount: num(r.eligibleAmount),
        pendingAmount: num(r.pendingAmount),
      })),
    );
  }),
);

/** GET /alerts – latest 5 unacknowledged alerts with the agent that raised them */
router.get(
  '/alerts',
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT al.id, al.level, al.message, al.created_at AS createdAt,
              ag.code AS agentCode, ag.name AS agentName, w.code AS warehouseCode
         FROM alerts al
         LEFT JOIN agent_runs r ON r.id = al.agent_run_id
         LEFT JOIN agents ag    ON ag.id = r.agent_id
         LEFT JOIN warehouses w ON w.id = al.warehouse_id
        WHERE al.acknowledged_at IS NULL
        ORDER BY al.created_at DESC, al.id DESC
        LIMIT 5`,
    );
    ok(res, rows);
  }),
);

/** GET /agents – every agent with its latest run (time, status) and review state */
router.get(
  '/agents',
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT ag.id, ag.code, ag.name, ag.description, ag.is_enabled AS isEnabled,
              r.id AS lastRunId, r.started_at AS lastRunAt, r.finished_at AS lastFinishedAt,
              r.status AS lastStatus, r.summary AS lastSummary,
              r.reviewed_at AS lastReviewedAt,
              (SELECT COUNT(*) FROM agent_runs x WHERE x.agent_id = ag.id) AS totalRuns,
              (SELECT COUNT(*) FROM agent_runs x
                WHERE x.agent_id = ag.id AND x.reviewed_at IS NULL AND x.status <> 'RUNNING') AS unreviewedRuns
         FROM agents ag
         LEFT JOIN agent_runs r ON r.id = (SELECT id FROM agent_runs x WHERE x.agent_id = ag.id
                                            ORDER BY x.started_at DESC, x.id DESC LIMIT 1)
        ORDER BY ag.id`,
    );
    ok(
      res,
      rows.map((r) => ({
        ...r,
        isEnabled: !!r.isEnabled,
        totalRuns: int(r.totalRuns),
        unreviewedRuns: int(r.unreviewedRuns),
      })),
    );
  }),
);

export default router;
