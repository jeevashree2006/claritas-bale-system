import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import '../Input/Input.css';
import './Select.css';

/** options: [{ value, label }] or ['A', 'B'] */
export default function Select({ label, options = [], placeholder, error, className = '', id, ...rest }) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className={`field ${error ? 'field--error' : ''} ${className}`}>
      {label && <label htmlFor={selectId} className="field__label">{label}</label>}
      <div className="field__control">
        <select id={selectId} className="field__input select" {...rest}>
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((o) => {
            const opt = typeof o === 'string' ? { value: o, label: o } : o;
            return <option key={opt.value} value={opt.value}>{opt.label}</option>;
          })}
        </select>
        <ChevronDown size={16} className="select__chevron" />
      </div>
      {error && <p className="field__error">{error}</p>}
    </div>
  );
}
