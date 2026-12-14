import { humanize } from './format';

/** Plain-language names for exception types (codes match the server). Unknown codes fall back to humanize(). */
export const EXCEPTION_TYPE_LABELS = {
  MAX_WAIT_EXCEEDED: 'Max wait exceeded',
  SMALL_LOT: 'Small lot',
  UNUSUAL_YIELD: 'Unusual yield',
  MACHINE_DOWNTIME: 'Machine downtime',
  MISSING_CONVERSION: 'Missing conversion',
  QUALITY_DEDUCTION: 'Quality deduction',
  DUPLICATE_CONVERSION: 'Possible duplicate conversion',
  DUPLICATE_BILL: 'Possible duplicate bill',
  LATE_CONVERSION: 'Late large conversion',
  FALLING_YIELD: 'Vendor yield falling',
  SUSPICIOUS_TRANSACTION: 'Suspicious transaction',
};
export const exceptionTypeLabel = (type) => EXCEPTION_TYPE_LABELS[type] || humanize(type);

/** Why a payment line exists (payments.basis) – label, badge tone, one-line meaning. */
export const PAYMENT_BASES = {
  FIFO: { label: 'FIFO', tone: 'primary', hint: 'Paid for kg converted into bales (oldest bill first)' },
  EXCEPTION: { label: 'Exception', tone: 'warning', hint: 'Paid because an exception was approved (BR-5)' },
  SMALL_LOT: { label: 'Small lot', tone: 'info', hint: 'Small lot paid in advance of bales (BR-6)' },
  PURCHASE_BASED: { label: 'Purchase-based', tone: 'secondary', hint: 'Paid on purchase while the warehouse ran in manual mode (BR-8)' },
  ZOHO_DIRECT: { label: 'Paid in Zoho', tone: 'danger', hint: 'Paid directly in Zoho Books, outside bale-based FIFO – later bales only cover it' },
};
