import { Badge } from '../ui-kit';

/**
 * One place that maps every status code used in the app to a colour and label.
 * Keep codes identical to the database ENUM values.
 */
const STATUS = {
  // generic
  ACTIVE: ['success', 'Active'],
  INACTIVE: ['neutral', 'Inactive'],
  // purchase bills
  RECEIVED: ['info', 'Received'],
  PENDING: ['warning', 'Pending baling'],
  PARTLY_BALED: ['info', 'Partly baled'],
  ELIGIBLE: ['success', 'Eligible'],
  CONVERSION_PENDING: ['warning', 'Conversion pending'],
  EXCEPTION: ['danger', 'Exception'],
  RELEASED: ['secondary', 'Released'],
  PAID: ['success', 'Paid'],
  ON_HOLD: ['warning', 'On hold'],
  // payments / exceptions / nettings (shown on bill detail and vendor statement)
  PENDING_APPROVAL: ['warning', 'Pending approval'],
  APPROVED: ['info', 'Approved'],
  REJECTED: ['danger', 'Rejected'],
  OPEN: ['warning', 'Open'],
  APPROVED_FULL: ['success', 'Approved (full)'],
  APPROVED_PARTIAL: ['info', 'Approved (partial)'],
  PROPOSED: ['warning', 'Proposed'],
  APPLIED: ['success', 'Applied'],
  DISMISSED: ['neutral', 'Dismissed'],
  // vendor messages
  DRAFT: ['warning', 'Draft'],
  SENT: ['success', 'Sent'],
  DISCARDED: ['neutral', 'Discarded'],
  // conversions
  PENDING_VERIFICATION: ['warning', 'Pending verification'],
  VERIFIED: ['success', 'Verified'],
  FLAGGED: ['danger', 'Flagged'],
  // downtime
  RESOLVED: ['neutral', 'Resolved'],
  // business rules
  PENDING_CONFIRMATION: ['warning', 'Pending confirmation'],
  CONFIRMED: ['success', 'Confirmed'],
  // uploaded reports
  UPLOADED: ['info', 'Uploaded'],
  VALIDATING: ['info', 'Validating'],
  VALIDATION_FAILED: ['danger', 'Validation failed'],
  VALIDATED: ['primary', 'Ready to import'],
  PARTIALLY_PROCESSED: ['warning', 'Partially processed'],
  PROCESSED: ['success', 'Processed'],
  // report rows
  VALID: ['success', 'Valid'],
  INVALID: ['danger', 'Invalid'],
  DUPLICATE: ['warning', 'Duplicate'],
  IMPORTED: ['success', 'Imported'],
  SKIPPED: ['neutral', 'Skipped'],
};

// Downtime ACTIVE should look urgent, unlike an active vendor
const OVERRIDES = { downtime: { ACTIVE: ['danger', 'Down'] } };

export default function StatusBadge({ status, context }) {
  if (!status) return <span className="text-muted">—</span>;
  const [tone, label] = OVERRIDES[context]?.[status] || STATUS[status] || ['neutral', status];
  return <Badge tone={tone} dot>{label}</Badge>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const statusLabel = (status) => STATUS[status]?.[1] || status;
