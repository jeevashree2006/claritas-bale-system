import api from '../../../services/api';

/** Exceptions + Approvals API (server: bale-payments/approvals.routes.js). */
export const getMeta = () => api.get('/approvals/meta').then((r) => r.data.data);
export const getPayment = (id) => api.get(`/approvals/${id}`).then((r) => r.data.data);
export const decidePayment = (id, body) => api.post(`/approvals/${id}/decision`, body).then((r) => r.data);
export const getException = (id) => api.get(`/approvals/exceptions/${id}`).then((r) => r.data.data);
export const decideException = (id, body) => api.post(`/approvals/exceptions/${id}/decision`, body).then((r) => r.data);
export const detectExceptions = () => api.post('/approvals/exceptions/detect').then((r) => r.data);

/** Netting + payment prep (server: bale-payments/netting.routes.js) – BR-6, BR-8, BR-9 */
export const decideNetting = (id, body) => api.post(`/netting/${id}/decision`, body).then((r) => r.data);
export const preparePayments = () => api.post('/netting/prepare', null, { timeout: 60000 }).then((r) => r.data);
export const NETTING_STATUSES = ['PROPOSED', 'ACTIVE', 'APPLIED', 'DISMISSED'];

export const EXCEPTION_TYPES = ['MAX_WAIT_EXCEEDED', 'SMALL_LOT', 'UNUSUAL_YIELD', 'MACHINE_DOWNTIME',
  'MISSING_CONVERSION', 'QUALITY_DEDUCTION', 'DUPLICATE_CONVERSION', 'DUPLICATE_BILL', 'LATE_CONVERSION', 'FALLING_YIELD',
  'SUSPICIOUS_TRANSACTION'];
export const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'];
export const EXCEPTION_STATUSES = ['OPEN', 'ON_HOLD', 'APPROVED_FULL', 'APPROVED_PARTIAL', 'REJECTED'];
export const PAYMENT_STATUSES = ['PENDING_APPROVAL', 'ON_HOLD', 'APPROVED', 'REJECTED', 'RELEASED', 'PAID'];
export const DECISIONS = ['APPROVE_FULL', 'APPROVE_PARTIAL', 'HOLD', 'REJECT'];
/** Only these can still be decided (mirrors the server) */
export const isDecidable = (status) => status === 'PENDING_APPROVAL' || status === 'ON_HOLD' || status === 'OPEN';
