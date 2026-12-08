import { LoaderCircle } from 'lucide-react';
import './Button.css';

/**
 * <Button variant="primary|secondary|outline|ghost|danger" size="sm|md|lg" icon={Plus} loading block>
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  block = false,
  type = 'button',
  className = '',
  children,
  disabled,
  ...rest
}) {
  const cls = ['btn', `btn--${variant}`, `btn--${size}`, block && 'btn--block', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || loading} {...rest}>
      {loading ? <LoaderCircle className="btn__spin" size={16} /> : Icon && <Icon size={16} />}
      {children && <span>{children}</span>}
      {IconRight && !loading && <IconRight size={16} />}
    </button>
  );
}
