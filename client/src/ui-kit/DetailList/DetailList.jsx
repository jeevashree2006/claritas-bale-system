import './DetailList.css';

/** Label/value pairs for detail views. items: [{ label, value, wide? }] */
export default function DetailList({ items = [], columns = 2 }) {
  return (
    <dl className={`detail-list detail-list--${columns}`}>
      {items.filter(Boolean).map((it) => (
        <div key={it.label} className={`detail-list__item ${it.wide ? 'detail-list__item--wide' : ''}`}>
          <dt>{it.label}</dt>
          <dd>{it.value === null || it.value === undefined || it.value === '' ? <span className="text-muted">—</span> : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
