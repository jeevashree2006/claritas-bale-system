import logoFull from '../assets/brand/claritas-logo.png';
import logoOnBlack from '../assets/brand/claritas-logo-on-black.png';
import logoMark from '../assets/brand/claritas-mark.png';
import './BrandLogo.css';

/**
 * Claritas Recyclers brand logo.
 * variant="full"    – transparent full logo, for dark surfaces (sidebar, login brand panel)
 * variant="badge"   – full logo on its black plate, for light surfaces (mobile login)
 * variant="mark"    – icon only, for tight spaces (collapsed sidebar)
 */
export default function BrandLogo({ variant = 'full', className = '' }) {
  const src = variant === 'mark' ? logoMark : variant === 'badge' ? logoOnBlack : logoFull;
  return (
    <img
      src={src}
      alt="Claritas Recyclers – Waste Management Company"
      className={`brand-logo brand-logo--${variant} ${className}`.trim()}
      draggable="false"
    />
  );
}
