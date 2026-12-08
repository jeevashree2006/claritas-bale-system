import Spinner from '../Spinner/Spinner';
import EmptyState from '../EmptyState/EmptyState';
import './Table.css';

/**
 * columns: [{ key, label, align?: 'left'|'right'|'center', render?: (row) => node, width? }]
 * rows:    array of objects (each needs `id` or pass rowKey)
 * Scrolls horizontally on small screens.
 */
export default function Table({ columns = [], rows = [], loading = false, rowKey = 'id', empty, onRowClick }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ textAlign: c.align || 'left', width: c.width }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={columns.length}><div className="table__state"><Spinner /></div></td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={columns.length}>{empty || <EmptyState title="No records yet" compact />}</td></tr>
          ) : (
            rows.map((row, i) => (
              <tr key={row[rowKey] ?? i} onClick={onRowClick ? () => onRowClick(row) : undefined} className={onRowClick ? 'table__row--click' : ''}>
                {columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align || 'left' }}>{c.render ? c.render(row) : row[c.key]}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
