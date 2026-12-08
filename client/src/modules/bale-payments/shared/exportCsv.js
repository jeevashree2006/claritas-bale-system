/**
 * Downloads rows as a CSV file (opens in Excel).
 *   exportCsv('payments.csv', rows, [{ key: 'payment_ref', label: 'Payment ref' }, { label: 'Vendor', value: (r) => r.vendor_name }])
 */
export default function exportCsv(fileName, rows, columns) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    // guard against spreadsheet formula injection
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(c.value ? c.value(r) : r[c.key])).join(',')).join('\r\n');
  const blob = new Blob([`﻿${header}\r\n${body}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
