import './KpiCard.css';

/** Dashboard metric tile. tone colours the icon chip: primary | secondary | success | warning | danger | info */
export default function KpiCard({ label, value, hint, icon: Icon, tone = 'primary', loading = false }) {
  return (
    <div className="kpi">
      <div className="kpi__top">
        <span className="kpi__label">{label}</span>
        {Icon && <span className={`kpi__icon kpi__icon--${tone}`}><Icon size={18} /></span>}
      </div>
      <div className="kpi__value">{loading ? <span className="kpi__skeleton" /> : value}</div>
      {hint && <p className="kpi__hint">{hint}</p>}
    </div>
  );
}
