import './Badge.css';

/** tone: neutral | primary | secondary | success | warning | danger | info */
export default function Badge({ tone = 'neutral', dot = false, children, className = '' }) {
  return (
    <span className={`badge badge--${tone} ${className}`}>
      {dot && <span className="badge__dot" />}
      {children}
    </span>
  );
}
