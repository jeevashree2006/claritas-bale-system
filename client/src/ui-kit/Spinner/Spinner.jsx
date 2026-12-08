import './Spinner.css';

export default function Spinner({ size = 28, label = 'Loading' }) {
  return <span className="spinner" style={{ width: size, height: size }} role="status" aria-label={label} />;
}

/** Full-area centred spinner, e.g. while restoring a session. */
export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="page-loader">
      <Spinner size={36} />
      <span className="text-muted">{label}</span>
    </div>
  );
}
