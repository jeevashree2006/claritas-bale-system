import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getErrorMessage } from '../services/api';

/**
 * Server-side paged list with filters.
 *   const list = usePagedList('/vendors', { status: '' });
 *   list.items, list.loading, list.error, list.filters, list.setFilter('status', 'ACTIVE'), list.setPage(2), list.reload()
 * Text in `filters.search` is debounced (350 ms). Any filter change resets to page 1.
 */
export default function usePagedList(url, initialFilters = {}, { pageSize = 20 } = {}) {
  const [filters, setFilters] = useState({ search: '', ...initialFilters });
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ items: [], total: 0, totalPages: 1, extra: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(filters.search), 350);
    return () => clearTimeout(t);
  }, [filters.search]);

  const load = useCallback(async () => {
    if (!url) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    const params = { page, pageSize };
    Object.entries({ ...filters, search: debouncedSearch }).forEach(([k, v]) => { if (v !== '' && v != null) params[k] = v; });
    try {
      const res = await api.get(url, { params });
      if (id !== requestId.current) return; // a newer request is in flight
      const { items, total, totalPages, ...extra } = res.data.data;
      setState({ items, total, totalPages, extra });
    } catch (err) {
      if (id === requestId.current) setError(getErrorMessage(err));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, page, pageSize, debouncedSearch, JSON.stringify({ ...filters, search: undefined })]);

  useEffect(() => { load(); }, [load]);

  const setFilter = useCallback((key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }, []);

  return {
    ...state, page, pageSize, setPage, filters, setFilter, loading, error, reload: load,
    pagination: { page, pageSize, total: state.total, totalPages: state.totalPages, onChange: setPage },
  };
}
