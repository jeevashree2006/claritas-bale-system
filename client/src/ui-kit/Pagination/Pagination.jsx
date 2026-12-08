import { ChevronLeft, ChevronRight } from 'lucide-react';
import IconButton from '../IconButton/IconButton';
import './Pagination.css';

/** Footer for paged tables. Hidden when there is nothing to page. */
export default function Pagination({ page, totalPages, total, pageSize, onChange }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="pagination">
      <span className="pagination__info">{from}–{to} of {total}</span>
      <div className="pagination__controls">
        <IconButton icon={ChevronLeft} label="Previous page" size="sm" variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)} />
        <span className="pagination__page">Page {page} of {totalPages}</span>
        <IconButton icon={ChevronRight} label="Next page" size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onChange(page + 1)} />
      </div>
    </div>
  );
}
