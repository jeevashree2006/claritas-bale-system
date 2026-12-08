import { useId } from 'react';
import '../Input/Input.css';
import './Textarea.css';

export default function Textarea({ label, error, hint, rows = 3, className = '', id, ...rest }) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <div className={`field ${error ? 'field--error' : ''} ${className}`}>
      {label && <label htmlFor={fieldId} className="field__label">{label}</label>}
      <textarea id={fieldId} rows={rows} className="field__input textarea" aria-invalid={!!error} {...rest} />
      {error ? <p className="field__error">{error}</p> : hint && <p className="field__hint">{hint}</p>}
    </div>
  );
}
