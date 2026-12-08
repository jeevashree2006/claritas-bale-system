const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

const isEmpty = (v) => v === null || v === undefined || v === '';

export const formatINR = (v) => (isEmpty(v) ? '—' : inr.format(Number(v)));
export const formatNumber = (v) => (isEmpty(v) ? '—' : num.format(Number(v)));
export const formatKg = (v) => (isEmpty(v) ? '—' : `${num.format(Number(v))} kg`);
export const formatPct = (v) => (isEmpty(v) ? '—' : `${num.format(Number(v))}%`);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-08' or '2026-12-08 14:30:00' → '08 Dec 2026' (string-based, no timezone shifts) */
export function formatDate(v) {
  if (!v) return '—';
  const [y, m, d] = String(v).slice(0, 10).split('-');
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** → '08 Dec 2026, 14:30' */
export function formatDateTime(v) {
  if (!v) return '—';
  const s = String(v).replace('T', ' ');
  return `${formatDate(s)}, ${s.slice(11, 16)}`;
}

/** 135 → '2h 15m' */
export function formatDuration(minutes) {
  if (isEmpty(minutes)) return '—';
  const m = Math.max(0, Number(minutes));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}

/** Today / now in IST for form defaults: '2026-12-08' and '2026-12-08T14:30' */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const nowISTInput = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 16);

/** DB 'YYYY-MM-DD HH:MM:SS' → value for <input type="datetime-local"> */
export const toDateTimeInput = (v) => (v ? String(v).replace(' ', 'T').slice(0, 16) : '');
