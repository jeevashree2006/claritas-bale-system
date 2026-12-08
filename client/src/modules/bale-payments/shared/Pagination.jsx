import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../../ui-kit';
import './shared.css';

/** "Showing 21–40 of 132" with Previous / Next. Hidden when everything fits on one page. */
export default function Pagination({ page, pageSize, total, onChange }) {
  if (!total || total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="mo-pagination">
      <span className="text-muted">Showing {from}–{to} of {total}</span>
      <div className="mo-pagination__buttons">
        <Button variant="outline" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
        <span className="mo-pagination__page">Page {page} of {pages}</span>
        <Button variant="outline" size="sm" iconRight={ChevronRight} disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </div>
  );
}
