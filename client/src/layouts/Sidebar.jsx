import { NavLink } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { modulesForRole } from '../config/modules';
import { ROLE_LABELS } from '../config/roles';
import { IconButton } from '../ui-kit';
import './Sidebar.css';

/** Module-wise navigation, generated from config/modules.js and filtered by the user's role. */
export default function Sidebar({ collapsed, mobile, open, onClose }) {
  const { role } = useAuth();
  const sections = modulesForRole(role);

  const cls = ['sidebar', collapsed && 'sidebar--collapsed', mobile && 'sidebar--mobile', mobile && open && 'sidebar--open']
    .filter(Boolean).join(' ');

  return (
    <aside className={cls} aria-label="Main navigation">
      <div className="sidebar__brand">
        <span className="sidebar__logo" aria-hidden="true">C</span>
        {!collapsed && (
          <div className="sidebar__brand-text">
            <strong>Claritas</strong>
            <span>Bale Payments</span>
          </div>
        )}
        {mobile && <IconButton icon={X} label="Close menu" className="sidebar__close" onClick={onClose} />}
      </div>

      <nav className="sidebar__nav">
        {sections.map((section) => (
          <div key={section.key} className="sidebar__section">
            {collapsed ? <div className="sidebar__divider" /> : <p className="sidebar__section-label">{section.label}</p>}
            {section.items.map((item) => (
              <NavLink
                key={item.key}
                to={item.path}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) => `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`}
              >
                <item.icon size={18} className="sidebar__icon" />
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="sidebar__footer">
          <span className="sidebar__role-dot" />
          Signed in as {ROLE_LABELS[role] || role}
        </div>
      )}
    </aside>
  );
}
