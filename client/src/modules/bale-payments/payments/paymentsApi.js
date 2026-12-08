import api from '../../../services/api';

/** Payment List API (/api/payments). Every call returns the `data` part of { success, data, message }. */
const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));

export const getPaymentFilters = async () => (await api.get('/payments/filters')).data.data;
export const getPayment = async (id) => (await api.get(`/payments/${id}`)).data.data;
export const exportPayments = async (filters) => (await api.get('/payments/export', { params: clean(filters), timeout: 60000 })).data;
export const releasePayment = async (id) => (await api.post(`/payments/${id}/release`)).data;
export const releaseBatch = async (ids) => (await api.post('/payments/release-batch', { ids })).data;
export const markPaid = async (id, body) => (await api.post(`/payments/${id}/mark-paid`, body)).data;
/** Status counts + amounts for the tabs (1-row list request). */
export const getPaymentSummary = async (filters) => (await api.get('/payments', { params: { ...clean(filters), page: 1, pageSize: 1 } })).data.data;
