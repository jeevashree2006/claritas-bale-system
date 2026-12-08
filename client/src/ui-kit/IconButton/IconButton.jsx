import './IconButton.css';

/** Square icon-only button. `label` is required for accessibility (aria-label + tooltip). */
export default function IconButton({ icon: Icon, label, variant = 'ghost', size = 'md', className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn icon-btn--${variant} icon-btn--${size} ${className}`}
      {...rest}
    >
      <Icon size={size === 'sm' ? 16 : 20} />
    </button>
  );
}
