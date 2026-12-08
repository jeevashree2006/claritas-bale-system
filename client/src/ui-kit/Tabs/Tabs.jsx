import './Tabs.css';

/** tabs: [{ value, label, count? }]. Controlled: pass `value` + `onChange`. Scrolls on mobile. */
export default function Tabs({ tabs = [], value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          className={`tabs__tab ${value === t.value ? 'tabs__tab--active' : ''}`}
          onClick={() => onChange?.(t.value)}
        >
          {t.label}
          {t.count != null && <span className="tabs__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
