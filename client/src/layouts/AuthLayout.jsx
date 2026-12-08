import { GitMerge, ShieldCheck, Bot } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import AuthAnimation from '../components/AuthAnimation';
import './AuthLayout.css';

const POINTS = [
  { icon: GitMerge, text: 'Vendors paid oldest-first, only for material actually baled' },
  { icon: ShieldCheck, text: 'Every exception needs a reason and an approver' },
  { icon: Bot, text: 'AI agents do the routine work – the MD reviews it' },
];

/** Split screen for sign-in: brand panel (hidden on mobile) + form panel. */
export default function AuthLayout({ children }) {
  return (
    <div className="auth">
      <aside className="auth__brand">
        <div className="auth__logo"><BrandLogo /></div>
        <div className="auth__pitch">
          <h1>Bale-Based Payment Automation</h1>
          <p>One place for purchases, baling, FIFO allocation and vendor payments.</p>
          <ul>
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text}><Icon size={18} /> {text}</li>
            ))}
          </ul>
          <AuthAnimation />
        </div>
        <p className="auth__foot">© {new Date().getFullYear()} Claritas</p>
      </aside>
      <main className="auth__panel">{children}</main>
    </div>
  );
}
