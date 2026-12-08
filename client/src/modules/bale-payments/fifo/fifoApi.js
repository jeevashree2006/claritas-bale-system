import api from '../../../services/api';

/** FIFO Allocation API (/api/fifo-runs). Every call returns the `data` part of { success, data, message }. */
const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));

export const getFifoPreview = async () => (await api.get('/fifo-runs/preview')).data.data;
export const getFifoRun = async (id) => (await api.get(`/fifo-runs/${id}`)).data.data;
/** Runs FIFO; scope is optional { warehouseId, gradeId }. Returns { data, message }. */
export const runFifo = async (scope) => (await api.post('/fifo-runs', clean(scope), { timeout: 120000 })).data;
/** All allocation lines for the current filters (for CSV export). */
export const getAllAllocations = async (filters) =>
  (await api.get('/fifo-runs/allocations', { params: { ...clean(filters), page: 1, pageSize: 5000 }, timeout: 60000 })).data.data;
