import { useId } from 'react';
import './Input.css';

/** Labelled text input. `icon` = leading icon, `right` = trailing element, `error` = validation text. */
export default function Input({ label, icon: Icon, error, hint, right, className = '', id, ...rest }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={`field ${error ? 'field--error' : ''} ${className}`}>
      {label && <label htmlFor={inputId} className="field__label">{label}</label>}
      <div className="field__control">
        {Icon && <Icon size={16} className="field__icon" />}
        <input
          id={inputId}
          className={`field__input ${Icon ? 'field__input--icon' : ''} ${right ? 'field__input--right' : ''}`}
          aria-invalid={!!error}
          {...rest}
        />
        {right && <div className="field__right">{right}</div>}
      </div>
      {error ? <p className="field__error">{error}</p> : hint && <p className="field__hint">{hint}</p>}
    </div>
  );
}
