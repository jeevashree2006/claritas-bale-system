/** Display formatters shared by Money Out screens (owner: Jeeva). */
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export const formatINR = (v) => (v === null || v === undefined || v === '' ? '—' : inr.format(Number(v)));
export const formatKg = (v) => (v === null || v === undefined || v === '' ? '—' : `${num.format(Number(v))} kg`);
export const formatNumber = (v) => (v === null || v === undefined || v === '' ? '—' : num.format(Number(v)));

/** API returns dates as strings (dateStrings: true): 'YYYY-MM-DD' or 'YYYY-MM-DD HH:mm:ss' */
export function formatDate(v) {
  if (!v) return '—';
  const [y, m, d] = String(v).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function formatDateTime(v) {
  if (!v) return '—';
  const s = String(v).replace('T', ' ');
  return `${formatDate(s)} ${s.slice(11, 16)}`.trim();
}

/** 'PENDING_APPROVAL' → 'Pending approval' */
export const humanize = (v) => (v ? String(v).toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—');
