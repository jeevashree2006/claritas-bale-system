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
  RECEIVED: 'RECEIVED',         // bill loaded, not yet evaluated
  PENDING: 'PENDING',           // nothing baled yet
  CONVERSION_PENDING: 'CONVERSION_PENDING', // BR-10: warehouse posted no conversion by the cutoff
  EXCEPTION: 'EXCEPTION',       // in the exception queue (open exception)
  PARTLY_BALED: 'PARTLY_BALED', // FIFO allocated part of the accepted kg
  ELIGIBLE: 'ELIGIBLE',         // FIFO allocated all accepted kg
  ON_HOLD: 'ON_HOLD',           // payment held by an approver
  RELEASED: 'RELEASED',         // payment released to Finance
  PAID: 'PAID',                 // payment confirmed paid
});

/** Bills FIFO never allocates to (a held payment must be decided first). Everything else is chosen by quantity. */
export const FIFO_SKIP_BILL_STATUSES = ['ON_HOLD'];
/** Kept for older imports: statuses that are still waiting for baled material */
export const FIFO_BILL_STATUSES = ['RECEIVED', 'PENDING', 'PARTLY_BALED', 'CONVERSION_PENDING', 'EXCEPTION'];

/** payments.basis values */
export const PAYMENT_BASIS = Object.freeze({
  FIFO: 'FIFO',                     // baled kg allocated by FIFO (BR-1, BR-2)
  EXCEPTION: 'EXCEPTION',           // approver released unbaled kg on an exception (BR-5)
  SMALL_LOT: 'SMALL_LOT',           // vendor total pending below the small-lot limit (BR-6)
  PURCHASE_BASED: 'PURCHASE_BASED', // warehouse in manual mode after long downtime (BR-8)
  ZOHO_DIRECT: 'ZOHO_DIRECT',       // Finance paid the bill directly in Zoho Books, outside the bale-based flow
});
/** Bases that pay for kg BEFORE they are baled – later bales cover them instead of paying twice */
export const ADVANCE_BASES = [PAYMENT_BASIS.EXCEPTION, PAYMENT_BASIS.SMALL_LOT, PAYMENT_BASIS.PURCHASE_BASED, PAYMENT_BASIS.ZOHO_DIRECT];
/** Advance payments that count as committed (pending / held / rejected ones do not) */
export const COMMITTED_PAYMENT_STATUSES = ['APPROVED', 'RELEASED', 'PAID'];
/** Conversions whose baled kg counts as available for FIFO */
export const FIFO_CONVERSION_STATUSES = ['RECORDED', 'VERIFIED'];
/** Exception statuses that block a bill from FIFO and from release */
export const BLOCKING_EXCEPTION_STATUSES = ['OPEN', 'ON_HOLD'];

/** MySQL named lock that makes FIFO runs mutually exclusive across API instances */
export const FIFO_LOCK_NAME = 'claritas_fifo_run';

/** Exception types handled by the Exceptions module, with the business rule each one reads */
// Small lots (BR-6) are paid by Payment Prep and long downtime (BR-8) moves the warehouse to manual mode,
// so neither needs an exception any more.
export const EXCEPTION_RULES = Object.freeze({
  MAX_WAIT_EXCEEDED: { ruleKeys: ['MAX_WAIT_DAYS'], severity: 'HIGH' },
  UNUSUAL_YIELD: { ruleKeys: ['YIELD_MIN_PCT', 'YIELD_MAX_PCT'], severity: 'MEDIUM' },
});

/** Exceptions raised by the Anomaly agent (approver reviews each one) */
export const ANOMALY_RULES = Object.freeze({
  FALLING_YIELD: { ruleKeys: ['ANOMALY_YIELD_DROP_PCT'], severity: 'MEDIUM' },
  LATE_CONVERSION: { ruleKeys: ['LATE_CONVERSION_DAYS'], severity: 'MEDIUM' },
  DUPLICATE_CONVERSION: { ruleKeys: [], severity: 'HIGH' },
  DUPLICATE_BILL: { ruleKeys: [], severity: 'HIGH' },
});

/** Exception types whose approval pays the bill's unbaled kg (creates an EXCEPTION payment) */
export const PAYING_EXCEPTION_TYPES = ['MAX_WAIT_EXCEEDED', 'MACHINE_DOWNTIME', 'SMALL_LOT'];

/** agents.code values (seeded in database/seed.js) */
export const AGENT = Object.freeze({
  REPORT_INTAKE: 'REPORT_INTAKE',
  VALIDATION: 'VALIDATION',
  FIFO_ALLOCATION: 'FIFO_ALLOCATION',
  EXCEPTION: 'EXCEPTION',
  PAYMENT_PREP: 'PAYMENT_PREP',
  ALERT: 'ALERT',
  CONVERSION_MONITOR: 'CONVERSION_MONITOR',
  ANOMALY: 'ANOMALY',
  VENDOR_COMM: 'VENDOR_COMM',
  REPORTING: 'REPORTING',
});

/** Money rounding used everywhere (₹, 2 decimals) */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
