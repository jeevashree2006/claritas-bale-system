import useApi from './useApi';

/** Active warehouses, grades, machines and vendors for dropdowns (GET /api/lookups). */
export default function useLookups() {
  const { data, loading, error, reload } = useApi('/lookups', { initial: { warehouses: [], grades: [], machines: [], vendors: [] } });
  const toOptions = (rows = []) => rows.map((r) => ({ value: String(r.id), label: `${r.code} – ${r.name}` }));
  return {
    ...data,
    loading,
    error,
    reload,
    warehouseOptions: toOptions(data?.warehouses),
    gradeOptions: toOptions(data?.grades),
    vendorOptions: toOptions(data?.vendors),
    machineOptions: (warehouseId) => toOptions((data?.machines || []).filter((m) => !warehouseId || String(m.warehouse_id) === String(warehouseId))),
  };
}
