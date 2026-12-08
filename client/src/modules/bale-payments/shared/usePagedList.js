import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getErrorMessage } from '../../../services/api';

/**
 * Paged, filterable GET for list endpoints that return { rows, total, page, pageSize }.
 *   const list = usePagedList('/payments', { status: '' });
 *   list.rows, list.total, list.loading, list.error, list.page, list.setPage,
 *   list.filters, list.setFilter('status', 'APPROVED'), list.reload()
 * Empty filter values are not sent. Changing a filter returns to page 1.
 */
export default function usePagedList(url, initialFilters = {}, { pageSize = 20 } = {}) {
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: null });
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const params = { page, pageSize };
      Object.entries(filters).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) params[k] = v; });
      const res = await api.get(url, { params });
      if (id !== reqId.current) return; // a newer request is in flight
      const data = res.data.data || {};
      setState({ rows: data.rows || [], total: data.total || 0, loading: false, error: null });
    } catch (err) {
      if (id !== reqId.current) return;
      setState({ rows: [], total: 0, loading: false, error: getErrorMessage(err) });
    }
  }, [url, page, pageSize, filters]);

  useEffect(() => { load(); }, [load]);

  const setFilter = useCallback((key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }, []);

  return { ...state, page, pageSize, setPage, filters, setFilter, setFilters, reload: load };
}
