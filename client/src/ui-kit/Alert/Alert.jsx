import { Info, CircleCheck, TriangleExclamationPoint, OctagonExclamationPoint, X } from 'lucide-react';
import './Alert.css';

const ICONS = { info: Info, success: CircleCheck, warning: TriangleExclamationPoint, danger: OctagonExclamationPoint };

/** Inline message banner. tone: info | success | warning | danger */
export default function Alert({ tone = 'info', title, children, onClose, action }) {
  const Icon = ICONS[tone] || Info;
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={18} className="alert__icon" />
      <div className="alert__content">
        {title && <p className="alert__title">{title}</p>}
        {children && <div className="alert__text">{children}</div>}
      </div>
      {action}
      {onClose && (
        <button type="button" className="alert__close" aria-label="Dismiss" onClick={onClose}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}
