import useApi from '../../../hooks/useApi';

/** GET /api/dashboard/money-out/summary → Money Out headline numbers (owner: Jeeva). */
export default function useMoneyOutSummary() {
  return useApi('/dashboard/money-out/summary');
}
