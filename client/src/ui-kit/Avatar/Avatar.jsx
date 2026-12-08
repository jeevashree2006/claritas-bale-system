import './Avatar.css';

const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';

export default function Avatar({ name, size = 'md', tone = 'primary' }) {
  return (
    <span className={`avatar avatar--${size} avatar--${tone}`} title={name} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
