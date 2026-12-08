import useApi from '../../hooks/useApi';

/** GET /api/dashboard/summary → counts used by both dashboards. */
export default function useDashboardSummary() {
  const { data, loading, error, reload } = useApi('/dashboard/summary');
  const fmt = (key) => (loading ? null : data?.[key] ?? '—');
  return { summary: data, loading, error, reload, fmt };
}
