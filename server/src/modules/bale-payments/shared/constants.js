/**
 * Money Out contract (owner: Jeeva). Every Money Out module imports statuses from here,
 * so FIFO → Approvals → Payment List agree on the same values.
 * Do not change a value without updating docs/money-out/CONTRACT.md.
 */

/** payments.status lifecycle */
export const PAYMENT_STATUS = Object.freeze({
  PENDING_APPROVAL: 'PENDING_APPROVAL', // created by a FIFO run
  APPROVED: 'APPROVED',                 // full or partial approval (approved_amount set)
  ON_HOLD: 'ON_HOLD',                   // held with a reason; can be decided again later
  REJECTED: 'REJECTED',                 // final; cannot be released
  RELEASED: 'RELEASED',                 // released to Finance; allocations locked
  PAID: 'PAID',                         // Finance confirmed with a Zoho payment reference
});

/** approvals.decision values (schema enum) */
export const DECISION = Object.freeze({
  APPROVE_FULL: 'APPROVE_FULL',
  APPROVE_PARTIAL: 'APPROVE_PARTIAL',
  HOLD: 'HOLD',
  REJECT: 'REJECT',
});
/** Decisions that must carry a written reason */
export const REASON_REQUIRED = [DECISION.APPROVE_PARTIAL, DECISION.HOLD, DECISION.REJECT];

/** purchase_bills.status values Money Out may set (schema enum, owned by Material In) */
export const BILL_STATUS = Object.freeze({
  PARTLY_BALED: 'PARTLY_BALED', // FIFO allocated part of the accepted kg
  ELIGIBLE: 'ELIGIBLE',         // FIFO allocated all accepted kg
  ON_HOLD: 'ON_HOLD',           // payment held by an approver
  RELEASED: 'RELEASED',         // payment released to Finance
  PAID: 'PAID',                 // payment confirmed paid
});

/** Bills FIFO may allocate to (still waiting for baled material) */
export const FIFO_BILL_STATUSES = ['RECEIVED', 'PENDING', 'PARTLY_BALED', 'CONVERSION_PENDING'];
/** Conversions whose baled kg counts as available for FIFO */
export const FIFO_CONVERSION_STATUSES = ['RECORDED', 'VERIFIED'];
/** Exception statuses that block a bill from FIFO and from release */
export const BLOCKING_EXCEPTION_STATUSES = ['OPEN', 'ON_HOLD'];

/** MySQL named lock that makes FIFO runs mutually exclusive across API instances */
export const FIFO_LOCK_NAME = 'claritas_fifo_run';

/** Exception types handled by the Exceptions module, with the business rule each one reads */
export const EXCEPTION_RULES = Object.freeze({
  MAX_WAIT_EXCEEDED: { ruleKeys: ['MAX_WAIT_DAYS'], severity: 'HIGH' },
  SMALL_LOT: { ruleKeys: ['SMALL_LOT_KG'], severity: 'LOW' },
  UNUSUAL_YIELD: { ruleKeys: ['YIELD_MIN_PCT', 'YIELD_MAX_PCT'], severity: 'MEDIUM' },
  MACHINE_DOWNTIME: { ruleKeys: ['DOWNTIME_GRACE_HRS'], severity: 'MEDIUM' },
});

/** agents.code values (seeded in database/seed.js) */
export const AGENT = Object.freeze({
  REPORT_INTAKE: 'REPORT_INTAKE',
  VALIDATION: 'VALIDATION',
  FIFO_ALLOCATION: 'FIFO_ALLOCATION',
  EXCEPTION: 'EXCEPTION',
  PAYMENT_PREP: 'PAYMENT_PREP',
  ALERT: 'ALERT',
});

/** Money rounding used everywhere (₹, 2 decimals) */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
